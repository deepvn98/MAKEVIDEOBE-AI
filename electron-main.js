
const { app, BrowserWindow, shell } = require('electron');
const express = require('express');
const cors = require('cors');
const puppeteer = require('puppeteer');
const path = require('path');
const os = require('os');
const fs = require('fs');

// --- PHẦN 1: SERVER AUTOMATION (PUPPETEER VERSION) ---
const server = express();
const PORT = 3001;
const LABS_FLOW_URL = 'https://labs.google/fx/vi/tools/flow';

const activeBrowsers = new Map();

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

server.post('/api/cancel-video', async (req, res) => {
    const { requestId } = req.body;
    console.log(`[PUPPETEER] Request to CANCEL job: ${requestId}`);
    if (activeBrowsers.has(requestId)) {
        try {
            const browser = activeBrowsers.get(requestId);
            await browser.close();
            activeBrowsers.delete(requestId);
            return res.json({ status: 'cancelled' });
        } catch (error) {
            return res.status(500).json({ error: 'Failed to close browser' });
        }
    } else {
        return res.status(404).json({ error: 'Job not found' });
    }
});

server.post('/api/generate-video', async (req, res) => {
  const { prompt, cookies, aspect_ratio, model, num_outputs, requestId } = req.body; 
  
  const aspectRatio = aspect_ratio;
  const outputCount = num_outputs;
  const currentRequestId = requestId || `req-${Date.now()}`;
  
  console.log(`[PUPPETEER] Job Started [${currentRequestId}]. Model: ${model}, Count: ${outputCount}, Ratio: ${aspectRatio}`);

  let browser = null;
  try {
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

    activeBrowsers.set(currentRequestId, browser);
    
    const pages = await browser.pages();
    const page = pages.length > 0 ? pages[0] : await browser.newPage();
    
    page.on('console', msg => {
        if (msg.type() === 'log') console.log(`[PAGE LOG]: ${msg.text()}`);
    });

    if (cookies) {
        const cookieObjects = parseCookieString(cookies);
        if (cookieObjects.length > 0) {
            await page.setCookie(...cookieObjects);
        }
    }

    await page.goto(LABS_FLOW_URL, { waitUntil: 'domcontentloaded' });

    // Wait for critical UI element (TextArea) to ensure page loaded
    try {
        await page.waitForSelector('textarea', { timeout: 15000 });
    } catch (e) {
        console.log('[PUPPETEER] Timeout waiting for textarea. Check Login.');
    }

    const isLoggedOut = await page.evaluate(() => {
        const bodyText = document.body.innerText;
        return bodyText.includes('Sign in') || bodyText.includes('Đăng nhập');
    });

    if (isLoggedOut) {
         await browser.close();
         activeBrowsers.delete(currentRequestId);
         return res.status(401).json({ error: 'AUTH_FAILED: Cookie hết hạn hoặc không hợp lệ.' });
    }

    // --- MAIN AUTOMATION SCRIPT ---
    const result = await page.evaluate(async (textToType, ratioTarget, modelName, targetCount) => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const log = (msg) => console.log(`[AUTO] ${msg}`);
        
        console.log('--- STARTING AUTOMATION V14 (Nuclear Shadow DOM Scan) ---');

        function isVisible(elem) {
            if (!elem) return false;
            const rect = elem.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.top >= 0;
        }

        const norm = (el) => (el.innerText || '').toLowerCase().trim();

        await sleep(2000);

        // 1. HANDLE "NEW PROJECT"
        const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
        const newProjectBtn = buttons.find(b => {
            if (!isVisible(b)) return false;
            const t = norm(b);
            return t.includes('new project') || t.includes('dự án mới');
        });
        
        if (newProjectBtn) {
            log('Found New Project button, clicking...');
            newProjectBtn.click();
            await sleep(2000);
        }

        // Locate Input Element Early
        const inputEl = document.querySelector('textarea');
        if (!inputEl) return { error: 'UI_TIMEOUT: Input Box not found.' };

        // 2. FIND SETTINGS PILL
        let settingsBtn = null;
        
        // Strategy A: Text match "Veo", "Fast", "Quality"
        settingsBtn = buttons.find(b => {
             if (!isVisible(b)) return false;
             const t = norm(b);
             return (t.includes('veo') || t.includes('fast') || t.includes('quality')) && !t.includes('volume') && !t.includes('mute');
        });

        // Strategy B: Icon match (tune/sliders)
        if (!settingsBtn) {
            const settingsIcons = ['tune', 'settings', 'instant_mix', 'filter_list', 'display_settings', 'tune'];
            settingsBtn = buttons.find(b => {
                if (!isVisible(b)) return false;
                return settingsIcons.includes(norm(b));
            });
        }

        // Strategy C: Structural/Spatial (Top Right of Input Container)
        if (!settingsBtn && inputEl) {
             let parent = inputEl.parentElement;
             // Go up levels to find container
             for(let i=0; i<4; i++) {
                 if(!parent) break;
                 const rectInput = inputEl.getBoundingClientRect();
                 const candidates = Array.from(parent.querySelectorAll('button, div[role="button"]'));
                 
                 // Find buttons strictly above the input top edge
                 const aboveBtns = candidates.filter(b => {
                     if (!isVisible(b) || b === inputEl) return false;
                     const r = b.getBoundingClientRect();
                     // Button must be above input
                     return r.bottom <= (rectInput.top + 50); 
                 });

                 // If we find candidates, pick the best one
                 if (aboveBtns.length > 0) {
                     // Filter out volume/mute
                     const validBtns = aboveBtns.filter(b => {
                        const t = norm(b);
                        return !t.includes('volume') && !t.includes('mute') && !t.includes('sound');
                     });
                     
                     // Prefer the one on the right side usually
                     if (validBtns.length > 0) {
                         // Sort by right-most
                         validBtns.sort((a,b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
                         settingsBtn = validBtns[0];
                         log('Found Settings Pill via Spatial Search (Above Input)');
                         break;
                     }
                 }
                 parent = parent.parentElement;
             }
        }

        let settingsOpened = false;
        if (settingsBtn) {
            log(`Found Settings Pill: ${settingsBtn.innerText.replace(/\n/g, ' ') || 'Icon'}`);
            settingsBtn.click();
            settingsOpened = true;
            await sleep(1500);
        } else {
             log('Settings Pill not found. Default settings will be used.');
        }

        // 3. CONFIGURE SETTINGS
        if (settingsOpened) {
            // Verify menu opened by checking for "Ratio" or "Tỷ lệ" text
            const hasMenu = document.body.innerText.includes('Tỷ lệ') || document.body.innerText.includes('Ratio');
            if (!hasMenu && settingsBtn) {
                log('Menu not detected, retrying click...');
                settingsBtn.click();
                await sleep(1500);
            }

            async function setDropdownValue(labelKeywords, valueText) {
                if (!valueText) return;
                log(`Configuring ${labelKeywords[0]} -> ${valueText}`);

                const labels = Array.from(document.querySelectorAll('*'));
                // Find label that matches keyword
                const labelEl = labels.reverse().find(el => {
                    if (!isVisible(el)) return false;
                    if (el.children.length > 2) return false;
                    const t = el.innerText.toLowerCase();
                    return labelKeywords.some(k => t.includes(k.toLowerCase()));
                });

                if (!labelEl) {
                    log(`Label ${labelKeywords[0]} not found.`);
                    return;
                }

                // Find trigger
                let p = labelEl.parentElement;
                let trigger = null;
                for(let i=0; i<4; i++) {
                    if(!p) break;
                    const candidates = Array.from(p.querySelectorAll('button, div[role="button"], div[class*="Select"]'));
                    trigger = candidates.find(c => isVisible(c) && c !== labelEl && !c.contains(labelEl));
                    if (trigger) break;
                    p = p.parentElement;
                }

                if (trigger) {
                    trigger.click();
                    await sleep(800);
                    // Find option
                    const options = Array.from(document.querySelectorAll('li, div[role="option"]'));
                    const targetOption = options.find(opt => {
                        if (!isVisible(opt)) return false;
                        const t = opt.innerText.toLowerCase();
                        const v = valueText.toLowerCase();
                        return !isNaN(parseInt(v)) ? t === v : t.includes(v);
                    });
                    if (targetOption) { targetOption.click(); await sleep(500); }
                    else { document.body.click(); await sleep(300); }
                }
            }

            if (ratioTarget) await setDropdownValue(['Tỷ lệ', 'Ratio'], ratioTarget);
            if (targetCount) await setDropdownValue(['Câu trả lời', 'Count', 'số lượng'], targetCount);
            if (modelName) {
                const safeModel = modelName.includes('fast') ? 'Fast' : 'Quality';
                await setDropdownValue(['Mô hình', 'Model'], safeModel);
            }
            
            // Close Settings
            const title = document.querySelector('h1');
            if(title) title.click(); else document.body.click();
            await sleep(500);
        }

        // 4. ENTER PROMPT
        inputEl.focus();
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
        nativeSetter.call(inputEl, '');
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await sleep(100);
        nativeSetter.call(inputEl, textToType);
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await sleep(1000);

        // 5. CLICK GENERATE
        log('Finding Generate/Arrow Button...');
        let genBtn = null;
        
        const ariaLabels = ['generate', 'run', 'create', 'tạo', 'gửi', 'send', 'start'];
        const visibleBtns = Array.from(document.querySelectorAll('button, div[role="button"]')).filter(b => isVisible(b) && !b.disabled);

        genBtn = visibleBtns.find(b => {
             const label = (b.getAttribute('aria-label') || '').toLowerCase();
             return ariaLabels.some(l => label.includes(l));
        });

        // Fallback Strategies (Spatial, Icon)
        if (!genBtn && inputEl) {
             let parent = inputEl.parentElement;
             for(let i=0; i<5; i++) {
                 if (!parent) break;
                 const childBtns = Array.from(parent.querySelectorAll('button, div[role="button"]'));
                 const candidates = childBtns.filter(b => isVisible(b) && !b.disabled && b !== inputEl);
                 if (candidates.length > 0) {
                     const lastBtn = candidates[candidates.length - 1];
                     const t = norm(lastBtn);
                     if (!t.includes('attach') && !t.includes('image') && !t.includes('thêm')) {
                         genBtn = lastBtn;
                         break;
                     }
                 }
                 parent = parent.parentElement;
             }
        }
        if (!genBtn) {
            const iconNames = ['arrow_forward', 'arrow_upward', 'send', 'sparkle'];
            genBtn = visibleBtns.reverse().find(b => iconNames.includes(norm(b)));
        }

        if (genBtn) {
            log(`Clicking Generate Button: ${genBtn.innerText || 'Icon'}`);
            genBtn.click();
            return { success: true };
        } else {
             return { error: 'UI_ERROR: Generate button not found.' };
        }

    }, prompt, aspectRatio, model, outputCount);

    if (result.error) {
        await browser.close();
        activeBrowsers.delete(currentRequestId);
        return res.status(500).json(result);
    }

    // 6. POLLING LOOP
    const startTime = Date.now();
    const MAX_WAIT = 600000; // 10 mins

    console.log(`[PUPPETEER] Phase 2: Scanning for Result Video (Nuclear Mode)...`);

    let finalVideoUrl = null;

    while (Date.now() - startTime < MAX_WAIT) {
        if (!browser.isConnected()) throw new Error("Browser disconnected.");

        try {
            finalVideoUrl = await page.evaluate(async () => {
                const sleep = ms => new Promise(r => setTimeout(r, ms));
                const log = (msg) => console.log(`[POLL] ${msg}`);
                
                // --- NUCLEAR SHADOW DOM SCANNER ---
                function collectAllElementsDeep(root = document.body, all = []) {
                    // Use TreeWalker to be faster than recursion on childNodes
                    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
                    let node;
                    while(node = walker.nextNode()) {
                        all.push(node);
                        if (node.shadowRoot) {
                            collectAllElementsDeep(node.shadowRoot, all);
                        }
                    }
                    return all;
                }

                // 1. Quota Check
                const bodyText = document.body.innerText.toLowerCase();
                if (bodyText.includes('quota exceeded') || bodyText.includes('hết hạn mức')) {
                    return 'ERROR_QUOTA';
                }

                const allNodes = collectAllElementsDeep();
                
                // 2. FIND VIDEO TAG DIRECTLY (Most Reliable)
                // Conditions: 
                // - Is a VIDEO tag
                // - Has a source
                // - Source is blob: or http: (not data:)
                // - readyState > 0 (Metadata loaded) OR width > 0 (Visible)
                
                const videos = allNodes.filter(el => el.tagName === 'VIDEO');
                // log(`Found ${videos.length} video tags in total DOM.`);

                for (const v of videos) {
                    const src = v.src || v.currentSrc || v.querySelector('source')?.src;
                    
                    if (src && (src.startsWith('blob:') || src.startsWith('http'))) {
                        // Check if it's the main result video
                        // Usually main result is somewhat large or playing
                        // Filter out tiny icon videos if any
                        const rect = v.getBoundingClientRect();
                        const isValidSize = (rect.width > 50 && rect.height > 50) || (v.videoWidth > 0);
                        
                        if (isValidSize) {
                            log(`Found Valid Video! Src: ${src.substring(0, 30)}... Size: ${rect.width}x${rect.height}`);
                            return src;
                        }
                    }
                }

                // 3. Fallback: Check for "Download" Anchor tags hidden in shadow roots
                // Sometimes the video tag is weird, but the download link is ready
                const downloadLinks = allNodes.filter(el => {
                    return el.tagName === 'A' && el.href && el.href.startsWith('blob:') && el.download;
                });

                if (downloadLinks.length > 0) {
                     log(`Found Direct Download Link: ${downloadLinks[0].href}`);
                     return downloadLinks[0].href;
                }

                return null;
            });
        } catch (e) {
            // Ignore temporary errors
        }

        if (finalVideoUrl === 'ERROR_QUOTA') {
             await browser.close();
             activeBrowsers.delete(currentRequestId);
             return res.status(429).json({ error: 'LABS_QUOTA_EXCEEDED' });
        }

        if (finalVideoUrl) break;

        await new Promise(r => setTimeout(r, 2000)); // Poll every 2s
    }

    await browser.close(); 
    activeBrowsers.delete(currentRequestId);

    if (finalVideoUrl) {
        return res.json({ videoUrl: finalVideoUrl });
    } else {
        return res.status(500).json({ error: 'TIMEOUT_WAIT_VIDEO' });
    }

  } catch (error) {
    console.error(`[PUPPETEER] Job ${currentRequestId} Failed:`, error.message);
    if (browser) try { await browser.close(); } catch(e) {}
    activeBrowsers.delete(currentRequestId);
    
    if (error.message.includes('Protocol error') || error.message.includes('Target closed')) {
        return res.status(499).json({ error: 'CANCELLED: Quá trình đã bị hủy.' });
    }
    res.status(500).json({ error: 'Puppeteer Error', details: error.message });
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