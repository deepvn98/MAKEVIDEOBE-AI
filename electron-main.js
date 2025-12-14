
const { app, BrowserWindow, shell } = require('electron');
const express = require('express');
const cors = require('cors');
const puppeteer = require('puppeteer');
const path = require('path');
const os = require('os');
const fs = require('fs');

// --- SERVER AUTOMATION (PERSISTENT SESSION - V17.15 - DROPDOWN FIX) ---
const server = express();
const PORT = 3001;
const LABS_FLOW_URL = 'https://labs.google/fx/vi/tools/flow';

// Map: projectId -> { browser: Browser, page: Page, isSetup: boolean, seenVideos: Set<string> }
const activeSessions = new Map();

server.use(cors());
server.use(express.json({ limit: '50mb' })); 

const findChromePath = () => {
    const platform = process.platform;
    if (platform === 'darwin') { 
        return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    }
    if (platform === 'win32') { 
        const paths = [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe')
        ];
        for (const p of paths) {
            if (fs.existsSync(p)) return p;
        }
    }
    return null;
};

const parseCookieString = (cookieString) => {
    if (!cookieString || typeof cookieString !== 'string') return [];
    const cleanString = cookieString.replace(/^Cookie:\s*/i, '');
    const RESERVED_KEYS = new Set(['expires', 'max-age', 'path', 'domain', 'secure', 'httponly', 'samesite']);

    return cleanString.split(';')
        .map(pair => {
            const parts = pair.split('=');
            if (parts.length < 2) return null; 
            const name = parts[0].trim();
            const value = parts.slice(1).join('=').trim(); 
            if (RESERVED_KEYS.has(name.toLowerCase())) return null;
            if (!name) return null;
            return { name, value, url: 'https://labs.google', path: '/', secure: true };
        })
        .filter(c => c !== null);
};

server.post('/api/close-session', async (req, res) => {
    const { projectId } = req.body;
    if (activeSessions.has(projectId)) {
        try {
            const session = activeSessions.get(projectId);
            if (session.browser) await session.browser.close();
            activeSessions.delete(projectId);
            return res.json({ status: 'closed' });
        } catch (error) {
            activeSessions.delete(projectId);
            return res.status(500).json({ error: 'Failed to close browser' });
        }
    }
    return res.json({ status: 'no_session_found' });
});

server.post('/api/generate-video', async (req, res) => {
  const { prompt, cookies, aspect_ratio, model, num_outputs, requestId, projectId } = req.body; 
  
  const sessionKey = (projectId && projectId.trim().length > 0) ? projectId : requestId;
  const isPersistent = (projectId && projectId.trim().length > 0);
  
  console.log(`[SESSION] Job [${requestId}] starting. SessionKey: [${sessionKey}]. Persistent: ${isPersistent}`);
  
  let browser = null;
  let page = null;
  let isNewSession = false;

  try {
    // 1. GET OR CREATE SESSION
    if (activeSessions.has(sessionKey)) {
        const session = activeSessions.get(sessionKey);
        if (session.browser && session.browser.isConnected()) {
            console.log(`[SESSION] Reusing existing browser for ${sessionKey}`);
            browser = session.browser;
            page = session.page;
        } else {
            console.log(`[SESSION] Browser disconnected. Recreating.`);
            activeSessions.delete(sessionKey);
        }
    }

    if (!browser) {
        isNewSession = true;
        console.log(`[SESSION] Launching NEW browser for ${sessionKey}`);
        const chromePath = findChromePath();
        browser = await puppeteer.launch({ 
            headless: false, 
            defaultViewport: null, 
            executablePath: chromePath || undefined, 
            args: [
                '--start-maximized',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-blink-features=AutomationControlled' 
            ],
            ignoreDefaultArgs: ['--enable-automation'] 
        });

        const pages = await browser.pages();
        page = pages.length > 0 ? pages[0] : await browser.newPage();
        
        page.on('console', msg => {
            if (msg.type() === 'log') console.log(`[PAGE LOG]: ${msg.text()}`);
        });

        if (cookies) {
            const cookieObjects = parseCookieString(cookies);
            if (cookieObjects.length > 0) await page.setCookie(...cookieObjects);
        }

        await page.goto(LABS_FLOW_URL, { waitUntil: 'domcontentloaded' });
        
        try { 
            await page.waitForFunction(() => {
                const body = document.body.innerText;
                return document.querySelector('textarea') || body.includes('Sign in') || body.includes('Đăng nhập');
            }, { timeout: 20000 });
        } catch (e) {
            console.log("Timeout waiting for initial load");
        }
        
        const isLoggedOut = await page.evaluate(() => {
            const bodyText = document.body.innerText;
            return bodyText.includes('Sign in') || bodyText.includes('Đăng nhập');
        });

        if (isLoggedOut) {
             await browser.close();
             return res.status(401).json({ error: 'AUTH_FAILED: Cookie hết hạn.' });
        }

        activeSessions.set(sessionKey, { 
            browser, 
            page, 
            isSetup: false, 
            seenVideos: [] 
        });
    }

    // 2. AUTOMATION LOGIC
    const sessionState = activeSessions.get(sessionKey);
    const needSetup = isNewSession || !sessionState.isSetup;
    const alreadySeenVideos = sessionState.seenVideos || [];

    const result = await page.evaluate(async (textToType, ratioTarget, modelName, targetCount, doSetup, seenUrls) => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const log = (msg) => console.log(`[AUTO] ${msg}`);
        const norm = (str) => (str || '').toLowerCase().trim();

        // IMPROVED IS_VISIBLE: Does not rely on offsetParent
        const isVisible = (el) => {
            if (!el) return false;
            const style = window.getComputedStyle(el);
            if (style.display === 'none') return false;
            if (style.visibility === 'hidden') return false;
            if (style.opacity === '0') return false;
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        };

        console.log(`--- AUTOMATION V17.15 DROPDOWN FIX (Setup: ${doSetup}) ---`);

        function deepAll(root = document.body, out = []) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
            let n;
            while (n = walker.nextNode()) {
                out.push(n);
                if (n.shadowRoot) deepAll(n.shadowRoot, out);
            }
            return out;
        }

        // ================= CLICK NEW PROJECT =================
        function findNewProjectButton() {
            const allNodes = deepAll().filter(isVisible);
            return allNodes.find(el => {
                if (el.tagName !== 'BUTTON' && el.getAttribute('role') !== 'button') return false;
                const html = (el.innerHTML || '').toLowerCase();
                const text = (el.innerText || '').toLowerCase().trim();
                
                if (text.includes('dự án mới') || text.includes('new project')) return true;
                if (html.includes('add_2')) return true;
                return false;
            });
        }

        if (doSetup) {
            const allNodes = deepAll().filter(isVisible);
            const inEditor = allNodes.some(el => {
                if (el.tagName !== 'BUTTON' && el.getAttribute('role') !== 'button') return false;
                const icon = el.querySelector('i');
                return icon && icon.innerText.trim() === 'tune';
            });

            if (!inEditor) {
                log('Not in Editor. searching New Project button...');
                let newProjectBtn = null;
                for(let i=0; i<20; i++) {
                     newProjectBtn = findNewProjectButton();
                     if(newProjectBtn) break;
                     await sleep(500);
                }

                if (newProjectBtn) {
                    log(`✅ Found 'New Project'. Clicking...`);
                    newProjectBtn.click();
                    await sleep(4000); 
                } else {
                    log('⚠️ New Project button not found.');
                }
            } else {
                log('Already in Editor.');
            }
            
            await configureSettings(ratioTarget, modelName, targetCount);
        }

        // ================= SETTINGS LOGIC (EXACT DOM BASED) =================
        async function configureSettings(ratio, model, count) {
            log(`Configuring Settings: Ratio=${ratio}, Model=${model}, Count=${count}`);

            const sleep = (ms) => new Promise(r => setTimeout(r, ms));

            // ---------- HELPERS ----------
            const isVisible = (el) => {
                if (!el) return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            };

            const click = async (el) => {
                el.scrollIntoView({ block: 'center' });
                el.click();
                await sleep(600);
            };

            // ---------- 1️⃣ OPEN SETTINGS (tune button) ----------
            let settingsBtn = null;
            for (let i = 0; i < 10; i++) {
                settingsBtn = Array.from(document.querySelectorAll('button'))
                    .find(b =>
                        isVisible(b) &&
                        b.querySelector('i')?.innerText.trim() === 'tune'
                    );
                if (settingsBtn) break;
                await sleep(500);
            }

            if (!settingsBtn) {
                log('❌ Settings button not found');
                return;
            }

            log('✅ Open Settings');
            await click(settingsBtn);

            // ---------- 2️⃣ WAIT SETTINGS PANEL (STABLE) ----------
            let settingsRoot = null;
            for (let i = 0; i < 15; i++) {
                const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [data-state="open"]'));
                settingsRoot = dialogs.find(d =>
                    d.querySelector('button[role="combobox"]')
                );
                if (settingsRoot && isVisible(settingsRoot)) break;
                await sleep(300);
            }

            if (!settingsRoot) {
                log('❌ Settings panel not visible');
                return { error: 'SETTINGS_NOT_VISIBLE' };
            }

            // ---------- 3️⃣ FIND COMBOBOXES BY LABEL ----------
            const findComboByLabel = (labelText) => {
                const buttons = Array.from(settingsRoot.querySelectorAll('button[role="combobox"]'));
                return buttons.find(btn =>
                    btn.innerText.toLowerCase().includes(labelText.toLowerCase())
                );
            };

            const ratioBox = findComboByLabel('Tỷ lệ');
            const countBox = findComboByLabel('Câu trả lời');
            const modelBox = findComboByLabel('Mô hình');

            // ---------- 4️⃣ OPTION PICKER ----------
            async function pickOption(comboBtn, keywords, label) {
                if (!comboBtn) {
                    log(`❌ ${label} combobox not found`);
                    return;
                }

                await click(comboBtn);

                let options = [];
                for (let i = 0; i < 10; i++) {
                    const popups = Array.from(
                        document.querySelectorAll('[data-radix-popper-content-wrapper]')
                    );

                    options = popups.flatMap(p =>
                        Array.from(p.querySelectorAll('[role="option"], div, li'))
                    ).filter(el => {
                        if (!isVisible(el)) return false;
                        const txt = el.innerText.toLowerCase();
                        return keywords.some(k => txt.includes(k));
                    });

                    if (options.length > 0) break;
                    await sleep(300);
                }

                const opt = options[0];

                if (opt) {
                    log(`✅ ${label}: ${opt.innerText}`);
                    await click(opt);
                } else {
                    log(`❌ ${label} option not found`);
                    document.body.click();
                    await sleep(300);
                }
            }

            async function pickCountOption(comboBtn, count) {
                if (!comboBtn) {
                    log(`❌ Count combobox not found`);
                    return;
                }

                await click(comboBtn);

                let options = [];
                for (let i = 0; i < 10; i++) {
                    const popups = Array.from(
                        document.querySelectorAll('[data-radix-popper-content-wrapper]')
                    );

                    options = popups.flatMap(p =>
                        Array.from(p.querySelectorAll('[role="option"], div, li'))
                    ).filter(el => {
                        if (!isVisible(el)) return false;
                        const txt = el.innerText.trim();
                        return /^\d+$/.test(txt); // ✅ CHỈ CHO PHÉP SỐ
                    });

                    if (options.length > 0) break;
                    await sleep(300);
                }

                const opt = options.find(o => o.innerText.trim() === String(count));

                if (opt) {
                    log(`✅ Count: ${opt.innerText}`);
                    await click(opt);
                } else {
                    log(`❌ Count option ${count} not found`);
                    document.body.click();
                    await sleep(300);
                }
            }

            // ---------- 5️⃣ APPLY SETTINGS ----------
            if (ratio) {
                const ratioKeys =
                    ratio === '16:9'
                        ? ['16:9', 'ngang', 'landscape']
                        : ['9:16', 'dọc', 'portrait', 'vertical'];

                await pickOption(ratioBox, ratioKeys, 'Ratio');
            }

            if (count) {
                await pickCountOption(countBox, count);
            }

            if (model) {
               const modelKeys = model.includes('quality')
                    ? ['quality', 'veo', '3.1']
                    : ['fast', 'veo', '3.1'];

                await pickOption(modelBox, modelKeys, 'Model');
            }

            // ---------- 6️⃣ CLOSE SETTINGS ----------
            log('Close Settings');
            await click(settingsBtn);
        }

        // ================= STEP B: INPUT & GENERATE =================
        async function inputAndGenerate(textToType) {
            // 1️⃣ FIND TEXTAREA
            let inputEl = null;
            for (let i = 0; i < 20; i++) {
                inputEl = document.querySelector('#PINHOLE_TEXT_AREA_ELEMENT_ID');
                if (inputEl && isVisible(inputEl)) break;
                await sleep(300);
            }

            if (!inputEl) {
                return { error: 'UI_ERROR: Prompt textarea not found' };
            }

            log('✅ Prompt textarea found');

            // 2️⃣ CLEAR & INPUT
            inputEl.focus();
            inputEl.value = '';
            inputEl.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(200);

            const nativeSetter = Object.getOwnPropertyDescriptor(
                window.HTMLTextAreaElement.prototype,
                'value'
            ).set;

            nativeSetter.call(inputEl, textToType);
            inputEl.dispatchEvent(new InputEvent('input', { bubbles: true }));
            await sleep(600);

            // 3️⃣ FIND GENERATE BUTTON
            let genBtn = null;
            for (let i = 0; i < 20; i++) {
                const buttons = Array.from(document.querySelectorAll('button'))
                    .filter(b => isVisible(b));

                genBtn = buttons.find(b => {
                    const icon = b.querySelector('i');
                    return icon && icon.innerText.trim() === 'arrow_forward';
                });

                if (genBtn && !genBtn.disabled) break;
                await sleep(300);
            }

            if (!genBtn) {
                return { error: 'UI_ERROR: Generate button not found' };
            }

            // 4️⃣ CLICK GENERATE
            log('🚀 Click Generate');
            genBtn.click();

            // 5️⃣ ⏳ WAIT UNTIL PROMPT RESET (CRITICAL)
            log('⏳ Waiting for prompt to reset...');
            for (let i = 0; i < 120; i++) { // tối đa ~60s
                if (inputEl.value.trim() === '') {
                    log('✅ Prompt reset → Ready for next scene');
                    return { success: true };
                }
                await sleep(500);
            }

            return { error: 'TIMEOUT_WAIT_PROMPT_RESET' };
        }
        const genResult = await inputAndGenerate(textToType);
        return genResult;
    }, prompt, aspect_ratio, model, num_outputs, needSetup, alreadySeenVideos);

    if (result.error) {
        console.error("Automation Error:", result.error);
        if (isNewSession) {
             await browser.close();
             activeSessions.delete(sessionKey);
        }
        return res.status(500).json(result);
    }

    sessionState.isSetup = true;

    // 3. WAIT FOR VIDEO
    const startTime = Date.now();
    const MAX_WAIT = 600000; 
    let finalVideoUrl = null;

    await new Promise(r => setTimeout(r, 5000));

    while (Date.now() - startTime < MAX_WAIT) {
        if (!browser.isConnected()) throw new Error("Browser disconnected.");

        finalVideoUrl = await page.evaluate(async (seenList) => {
             function collectDeep(root = document.body, all = []) {
                const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
                let node;
                while(node = walker.nextNode()) {
                    all.push(node);
                    if (node.shadowRoot) collectDeep(node.shadowRoot, all);
                }
                return all;
             }
             const allNodes = collectDeep();
             
             const downloadLinks = allNodes.filter(el => el.tagName === 'A' && el.href && el.href.startsWith('blob:') && el.download);
             const videos = allNodes.filter(el => el.tagName === 'VIDEO');
             
             const candidates = [];
             videos.forEach(v => {
                 const src = v.src || v.currentSrc || v.querySelector('source')?.src;
                 if (src && (src.startsWith('blob:') || src.startsWith('http'))) {
                     const rect = v.getBoundingClientRect();
                     if (rect.width > 50) candidates.push(src);
                 }
             });
             downloadLinks.forEach(a => candidates.push(a.href));

             for (let i = candidates.length - 1; i >= 0; i--) {
                 if (!seenList.includes(candidates[i])) return candidates[i];
             }
             return null;
        }, sessionState.seenVideos);

        if (finalVideoUrl) break;
        
        const isQuota = await page.evaluate(() => document.body.innerText.toLowerCase().includes('quota exceeded'));
        if (isQuota) return res.status(429).json({ error: 'LABS_QUOTA_EXCEEDED' });
        
        await new Promise(r => setTimeout(r, 3000));
    }

    if (!isPersistent) {
        console.log("Single-use session completed. Closing browser.");
        await browser.close();
        activeSessions.delete(sessionKey);
    } else {
        if (finalVideoUrl) sessionState.seenVideos.push(finalVideoUrl);
    }

    if (finalVideoUrl) return res.json({ videoUrl: finalVideoUrl });
    else return res.status(500).json({ error: 'TIMEOUT_WAIT_VIDEO' });

  } catch (error) {
    console.error(`[SESSION] Critical Error:`, error.message);
    if (!isPersistent && browser) {
        try { await browser.close(); } catch(e) {}
        activeSessions.delete(sessionKey);
    }
    return res.status(500).json({ error: 'Automation Error', details: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`MakeVideo Automation Server running on port ${PORT}`);
});

let mainWindow;

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "MakeVideo AI",
    backgroundColor: '#0f172a',
    darkTheme: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  const startUrl = 'http://localhost:3000';
  mainWindow.loadURL(startUrl);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
};

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});