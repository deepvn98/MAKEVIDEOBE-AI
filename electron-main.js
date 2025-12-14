
const { app, BrowserWindow, shell } = require('electron');
const express = require('express');
const cors = require('cors');
const puppeteer = require('puppeteer');
const path = require('path');
const os = require('os');
const fs = require('fs');

// --- SERVER AUTOMATION (PERSISTENT SESSION - V17.2 - FULL SETTINGS) ---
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
  
  // Explicitly check projectId validity. It must be a non-empty string to be persistent.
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
    // Force setup if new session OR if it hasn't been setup yet
    const needSetup = isNewSession || !sessionState.isSetup;

    const alreadySeenVideos = sessionState.seenVideos || [];

    const result = await page.evaluate(async (textToType, ratioTarget, modelName, targetCount, doSetup, seenUrls) => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const log = (msg) => console.log(`[AUTO] ${msg}`);
        const norm = (str) => (str || '').toLowerCase().trim();
        
        console.log(`--- AUTOMATION V17.2 START (Setup: ${doSetup}) ---`);

        // DOM Helpers
        function isVisible(elem) {
            if (!elem) return false;
            const rect = elem.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.top >= 0 && window.getComputedStyle(elem).visibility !== 'hidden';
        }

        function findAllDeep(tagName, root = document.body, list = []) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
            let node;
            while(node = walker.nextNode()) {
                if (node.tagName === tagName || tagName === '*') list.push(node);
                if (node.shadowRoot) findAllDeep(tagName, node.shadowRoot, list);
            }
            return list;
        }
        
        function findElementByText(tagName, textList) {
            const all = findAllDeep(tagName).filter(isVisible);
            return all.find(el => {
                const t = norm(el.innerText);
                const aria = norm(el.getAttribute('aria-label'));
                return textList.some(k => t.includes(k) || aria.includes(k));
            });
        }

        // --- SETTINGS CONFIGURATION LOGIC ---
        async function configureSettings(ratio, model, count) {
            log(`Configuring Settings: Ratio=${ratio}, Model=${model}, Count=${count}`);
            
            // 1. Find Settings Button (Slider Icon)
            // It is usually near the input or top right of the input box area
            // Look for aria-label "Settings" or "Cài đặt" or icon 'tune'
            const allBtns = findAllDeep('BUTTON').concat(findAllDeep('DIV', document.body, [])).filter(isVisible);
            let settingsBtn = allBtns.find(b => {
                const aria = norm(b.getAttribute('aria-label'));
                const icon = b.querySelector('svg'); 
                const iconHtml = icon ? icon.innerHTML : '';
                // 'tune' icon path usually distinctive, or rely on label
                return aria.includes('setting') || aria.includes('cài đặt') || aria.includes('tùy chọn');
            });

            // Fallback: finding specific 'tune' icon via SVG path if label fails?
            // Usually Labs has good aria-labels.
            
            if (!settingsBtn) {
                 log("Settings button not found by label. Trying to find 'Veo' pill to open settings.");
                 // Sometimes clicking the model name pill opens settings
                 settingsBtn = allBtns.find(b => norm(b.innerText).includes('veo'));
            }

            if (settingsBtn) {
                log("Found Settings button/pill. Clicking...");
                settingsBtn.click();
                await sleep(1500); // Wait for popover
                
                // 2. Select Ratio
                if (ratio) {
                    const ratioMap = { '16:9': '16:9', '9:16': '9:16', '1:1': '1:1' };
                    const targetRatio = ratioMap[ratio];
                    if (targetRatio) {
                        const allDivs = findAllDeep('DIV').filter(isVisible);
                        // Find a div/button containing the ratio text
                        const ratioOption = allDivs.find(d => norm(d.innerText) === targetRatio);
                        if (ratioOption) {
                            log(`Clicking Ratio: ${targetRatio}`);
                            ratioOption.click();
                            await sleep(500);
                        }
                    }
                }

                // 3. Select Model
                // 'veo-3.1-fast' or 'veo-3.1-quality'
                if (model) {
                     const isFast = model.includes('fast');
                     const modelKeyword = isFast ? 'fast' : 'quality'; // Keyword to look for (e.g., "Fast", "Nhanh", "Chất lượng")
                     // Vietnamese keywords: "Nhanh" (Fast), "Chất lượng cao" (Quality)
                     
                     const allDivs = findAllDeep('DIV').filter(isVisible);
                     // Look for container with "Veo 3.1" AND the keyword
                     const modelOption = allDivs.find(d => {
                         const t = norm(d.innerText);
                         return t.includes('veo') && (t.includes(modelKeyword) || (isFast && t.includes('nhanh')));
                     });
                     
                     if (modelOption) {
                         log(`Clicking Model: ${model}`);
                         modelOption.click();
                         await sleep(500);
                     }
                }
                
                // 4. Select Count
                if (count) {
                    const countStr = String(count); // "1", "2", ...
                    // Usually simple circular buttons with numbers or "x1", "x2"
                    const allDivs = findAllDeep('DIV').filter(isVisible);
                    // Find exactly the number
                    const countOption = allDivs.find(d => {
                         const t = d.innerText.trim();
                         return t === countStr || t === `x${countStr}`;
                    });
                     if (countOption) {
                         log(`Clicking Count: ${count}`);
                         countOption.click();
                         await sleep(500);
                     }
                }

                // 5. Close Settings (Click backdrop or close button)
                // Just clicking body usually works if it's a popover
                document.body.click();
                await sleep(500);

            } else {
                log("Warning: Could not find Settings button.");
            }
        }

        await sleep(1000);

        // --- STEP A: INITIAL SETUP ---
        // Only run if this is a fresh session or explicitly requested
        if (doSetup) {
            // 1. Click New Project
            let newProjectBtn = findElementByText('BUTTON', ['new project', 'dự án mới']);
            if (newProjectBtn) {
                log('Setup: Clicking New Project...');
                newProjectBtn.click();
                await sleep(2000);
            }
            
            // 2. Configure Settings (CRITICAL FIX)
            await configureSettings(ratioTarget, modelName, targetCount);
        }

        // --- STEP B: INPUT & GENERATE ---
        
        let inputEl = null;
        for(let i=0; i<10; i++) {
            const inputs = findAllDeep('TEXTAREA').filter(isVisible);
            if (inputs.length > 0) inputEl = inputs[inputs.length - 1]; 
            if(inputEl) break;
            await sleep(500);
        }
        
        if (!inputEl) return { error: 'UI_ERROR: Input TextArea not found' };

        log('Waiting for Input/Button Ready...');
        for(let i=0; i<60; i++) { 
            if (!inputEl.disabled) break;
            await sleep(500);
        }

        // Input Text
        inputEl.focus();
        document.execCommand('selectAll', false, null);
        document.execCommand('delete', false, null);
        await sleep(200);

        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
        nativeSetter.call(inputEl, textToType);
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await sleep(800);

        // Find Generate Button (Relative Search)
        // Find button closest to input in DOM hierarchy
        let genBtn = null;
        const potentialBtns = findAllDeep('BUTTON').concat(findAllDeep('DIV', document.body, [])).filter(b => {
             if (!isVisible(b)) return false;
             if (b === inputEl) return false;
             const aria = norm(b.getAttribute('aria-label'));
             // Exclude common tools
             if (aria.includes('setting') || aria.includes('upload') || aria.includes('image')) return false;
             if (aria.includes('stop') || aria.includes('cancel')) return false;
             return true;
        });
        
        // Filter those that look like send/generate buttons (icon-only or specific text)
        // Labs generate button is usually an arrow or sparkle icon at bottom right of input container
        genBtn = potentialBtns.find(b => {
            const aria = norm(b.getAttribute('aria-label'));
            return aria === 'run' || aria === 'generate' || aria === 'send prompt' || aria === 'tạo' || aria === 'gửi';
        });

        if (!genBtn) {
             // Heuristic: Last button in the container of the textarea
             let parent = inputEl.parentElement;
             while(parent) {
                 const kids = Array.from(parent.querySelectorAll('button, div[role="button"]')).filter(isVisible);
                 if (kids.length > 0 && kids[kids.length-1] !== inputEl) {
                     genBtn = kids[kids.length-1];
                     break;
                 }
                 parent = parent.parentElement;
                 if (parent === document.body) break;
             }
        }

        if (genBtn) {
            log(`Found Generate Button. Clicking...`);
            genBtn.click();
        } else {
            return { error: 'UI_ERROR: Generate button not found' };
        }

        return { success: true };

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