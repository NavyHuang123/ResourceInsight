/**
 * CRP 浏览器池管理器
 *
 * 维护持久 Puppeteer 连接，在浏览器上下文执行 fetch()。
 * SmartGate/IOA mTLS 自动处理认证，无需手动 Cookie。
 *
 * 参考来源：yunxiao-agent/server/crpBrowser.js
 */
const os = require('os');
const path = require('path');
const fs = require('fs');

const CDP_PORT = parseInt(process.env.CRP_BROWSER_CDP_PORT || '9222', 10);
const CRP_ORIGIN = 'https://crp.woa.com';
const DEFAULT_FETCH_TIMEOUT = 30000;

// Linux 无 X Server 时必须 headless；Windows/macOS 可以 headful 以便利用桌面登录态
const IS_HEADLESS = os.platform() === 'linux' ? 'new' : false;

let _browser = null;
let _page = null;
let _pageReady = false;
let _connecting = false;
let _connectPromise = null;

function findChromePath() {
  const p = os.platform();
  const c = [];
  if (p === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pfx = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const la = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    c.push(path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    c.push(path.join(pfx, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    c.push(path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    c.push(path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  } else if (p === 'darwin') {
    c.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    c.push('/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium');
  }
  for (const x of c) {
    if (fs.existsSync(x)) return x;
  }
  return null;
}

function _findUserDataDir() {
  const p = os.platform(),
    h = os.homedir(),
    c = [];
  if (p === 'win32') {
    const la = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
    c.push(path.join(la, 'Google', 'Chrome', 'User Data'));
  } else if (p === 'darwin') {
    c.push(path.join(h, 'Library', 'Application Support', 'Google', 'Chrome'));
  } else {
    c.push(path.join(h, '.config', 'google-chrome'));
  }
  for (const d of c) {
    if (fs.existsSync(d)) return d;
  }
  return null;
}

async function _cleanup() {
  if (_page) {
    try {
      await _page.close();
    } catch (_e) {
      /* ignore close errors */
    }
    _page = null;
  }
  _pageReady = false;
}

/**
 * 获取或创建浏览器连接
 */
async function getOrCreateBrowser() {
  if (_browser && _page && _pageReady) {
    try {
      await _page.evaluate(() => true);
      return { browser: _browser, page: _page };
    } catch (_e) {
      console.log('[CRP-Browser] 连接断开，重连…');
      await _cleanup();
    }
  }
  if (_connecting && _connectPromise) return _connectPromise;
  _connecting = true;
  _connectPromise = _doConnect();
  try {
    return await _connectPromise;
  } finally {
    _connecting = false;
    _connectPromise = null;
  }
}

async function _doConnect() {
  let puppeteer;
  try {
    puppeteer = require('puppeteer-core');
  } catch (loadErr) {
    throw new Error('puppeteer-core 未安装，无法使用 CRP 浏览器模式。请运行: npm i puppeteer-core', {
      cause: loadErr
    });
  }
  console.log('[CRP-Browser] 开始连接浏览器…');

  // 策略1: 连接已运行的 Chrome CDP
  try {
    _browser = await puppeteer.connect({
      browserURL: `http://127.0.0.1:${CDP_PORT}`,
      defaultViewport: null
    });
    console.log('[CRP-Browser] ✅ 已连接到现有 Chrome');
  } catch (err) {
    console.log(`[CRP-Browser] CDP 连接失败: ${err.message.substring(0, 60)}`);
    const chromePath = findChromePath();
    if (!chromePath) throw new Error('未找到 Chrome 浏览器，无法启动 CRP Browser', { cause: err });

    // 策略2: 启动新 Chrome
    const userDataDir = _findUserDataDir();
    const launchDir = userDataDir || path.join(os.tmpdir(), 'ri-crp-browser');
    console.log(`[CRP-Browser] 启动 Chrome: ${launchDir}`);
    try {
      _browser = await puppeteer.launch({
        executablePath: chromePath,
        headless: IS_HEADLESS,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--no-first-run',
          '--ignore-certificate-errors',
          `--remote-debugging-port=${CDP_PORT}`,
          ...(IS_HEADLESS ? ['--disable-gpu', '--disable-dev-shm-usage'] : []),
          `--user-data-dir=${launchDir}`
        ],
        timeout: 30000,
        defaultViewport: IS_HEADLESS ? { width: 1280, height: 800 } : null
      });
    } catch (e2) {
      if (userDataDir) {
        const tmpDir = path.join(os.tmpdir(), 'ri-crp-browser');
        _browser = await puppeteer.launch({
          executablePath: chromePath,
          headless: IS_HEADLESS,
          args: [
            '--no-sandbox',
            '--no-first-run',
            '--ignore-certificate-errors',
            ...(IS_HEADLESS ? ['--disable-gpu', '--disable-dev-shm-usage'] : []),
            `--remote-debugging-port=${CDP_PORT + 1}`,
            `--user-data-dir=${tmpDir}`
          ],
          timeout: 30000,
          defaultViewport: IS_HEADLESS ? { width: 1280, height: 800 } : null
        });
      } else {
        throw e2;
      }
    }
    console.log('[CRP-Browser] ✅ Chrome 已启动');
  }

  _browser.on('disconnected', () => {
    console.log('[CRP-Browser] ⚠️ 浏览器断开');
    _browser = null;
    _page = null;
    _pageReady = false;
  });

  await _initPage();
  return { browser: _browser, page: _page };
}

async function _initPage() {
  if (!_browser) throw new Error('浏览器未连接');
  _page = await _browser.newPage();
  _pageReady = false;
  await _page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'
  );

  console.log('[CRP-Browser] 导航到 crp.woa.com…');
  try {
    await _page.goto(`${CRP_ORIGIN}/report/history-scale-feature`, {
      waitUntil: 'networkidle2',
      timeout: 60000
    });
  } catch (e) {
    console.log(`[CRP-Browser] 导航超时，继续: ${e.message.substring(0, 60)}`);
  }
  console.log(`[CRP-Browser] 页面 URL: ${_page.url()}`);
  await new Promise((r) => setTimeout(r, 3000));
  _pageReady = true;
  console.log('[CRP-Browser] ✅ CRP 页面就绪');
}

/**
 * 在浏览器中执行 CRP API fetch 请求（核心方法）
 *
 * @param {string} apiPath - API 路径
 * @param {Object} body - JSON-RPC 请求体
 * @param {Object} [opts] - 选项
 * @returns {Promise<Object>} - 解析后的 JSON result
 */
async function crpFetch(apiPath, body, opts = {}) {
  const { page } = await getOrCreateBrowser();
  const timeout = opts.timeout || DEFAULT_FETCH_TIMEOUT;
  const referer = opts.referer || `${CRP_ORIGIN}/`;
  const url = `${CRP_ORIGIN}${apiPath}`;

  console.log(`[CRP-Browser] fetch ${url}, body: ${JSON.stringify(body).substring(0, 200)}`);

  // page.evaluate 在浏览器上下文执行：fetch/AbortController 是浏览器全局对象
  /* eslint-disable no-undef */
  const result = await page.evaluate(
    async (fetchUrl, fetchBody, fetchReferer, fetchTimeout) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), fetchTimeout);
      try {
        const res = await fetch(fetchUrl, {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            Accept: 'application/json, text/plain, */*',
            Referer: fetchReferer
          },
          body: JSON.stringify(fetchBody)
        });
        clearTimeout(timer);

        const status = res.status;
        if (status === 301 || status === 302) {
          return { __error: true, __cookieExpired: true, message: `HTTP ${status} 重定向（Cookie 过期）` };
        }
        if (status === 401 || status === 403) {
          return { __error: true, __cookieExpired: true, message: `HTTP ${status} 认证失败` };
        }
        if (status === 404) {
          return { __error: true, message: `HTTP 404 API 端点不存在` };
        }

        const text = await res.text();
        try {
          const json = JSON.parse(text);
          if (json.status === 500 || json.error) {
            return {
              __error: true,
              message: json.error?.message || json.error || json.message || 'Server Error',
              crpResponse: json
            };
          }
          if (json.result !== undefined) return { __data: json.result };
          return { __data: json };
        } catch (_parseErr) {
          const isLogin = text.includes('login') || text.includes('passport') || text.includes('<html');
          if (isLogin) {
            return { __error: true, __cookieExpired: true, message: 'Cookie 过期（返回登录页）' };
          }
          return { __error: true, message: `响应解析失败(HTTP ${status}): ${text.substring(0, 200)}` };
        }
      } catch (fetchErr) {
        clearTimeout(timer);
        if (fetchErr.name === 'AbortError') {
          return { __error: true, message: `请求超时(${fetchTimeout / 1000}s)` };
        }
        return { __error: true, message: `fetch 失败: ${fetchErr.message}` };
      }
    },
    url,
    body,
    referer,
    timeout
  );
  /* eslint-enable no-undef */

  if (result && result.__error) {
    const err = new Error(`CRP API错误: ${result.message}`);
    if (result.__cookieExpired) err._cookieExpired = true;
    if (result.crpResponse) err.crpResponse = result.crpResponse;
    throw err;
  }

  return result.__data !== undefined ? result.__data : result;
}

/**
 * 检查浏览器模式是否可用
 */
function checkBrowserAvailable() {
  try {
    require.resolve('puppeteer-core');
  } catch (_e) {
    return { available: false, reason: 'puppeteer-core 未安装' };
  }
  if (_browser && _pageReady) return { available: true, reason: '浏览器已连接' };
  const chromePath = findChromePath();
  if (!chromePath) return { available: false, reason: '未找到 Chrome 浏览器' };
  return { available: true, chromePath };
}

/**
 * 关闭浏览器池
 */
async function closeBrowser() {
  await _cleanup();
  if (_browser) {
    try {
      await _browser.close();
    } catch (_e) {
      /* ignore close errors */
    }
    _browser = null;
  }
  console.log('[CRP-Browser] 浏览器已关闭');
}

/**
 * 获取浏览器池状态
 */
function getStatus() {
  return {
    connected: !!_browser,
    pageReady: _pageReady,
    pageUrl: _page
      ? (() => {
          try {
            return _page.url();
          } catch (_e) {
            return null;
          }
        })()
      : null
  };
}

module.exports = {
  crpFetch,
  getOrCreateBrowser,
  checkBrowserAvailable,
  closeBrowser,
  getStatus,
  findChromePath,
  CRP_ORIGIN
};
