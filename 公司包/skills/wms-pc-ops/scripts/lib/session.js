/**
 * 浏览器会话：持久化 profile + 登录快照恢复 + 统一导航
 */
const fs = require('fs');
const path = require('path');
const { loadConfig, resolvePlaywright } = require('./env');

let _ctx = null;
let _page = null;
let _browserRef = null;

/**
 * 取得登录态页面。复用同一 context，多次调用不重复开窗。
 *
 * 两种模式：
 * - **独占模式**（默认）：launchPersistentContext 拉起自己的 chrome。profile 独占锁，
 *   同一时刻只能有一个进程，**无法并行**。
 * - **CDP 共享模式**：设 `WMS_CDP_PORT` 环境变量后，连接到主控已启动的 chrome 实例的
 *   默认 context，各进程各开一个 page（tab）。cookies/localStorage 天然共享，
 *   无需重新注入登录态，**可多进程并行**。
 *
 * 并行改造的原因：profile 是 272MB 的独占锁，多进程启动会 exitCode=21 直接失败。
 * 详见 `references/06-并行执行与耗时采集.md`。
 *
 * @param {object} opts { fresh: 是否强制新建 context }
 */
async function getPage(opts = {}) {
  if (_page && !_ctx.isClosed() && !opts.fresh) return _page;
  const cfg = loadConfig();
  const { chromium } = resolvePlaywright();

  const cdpPort = process.env.WMS_CDP_PORT;
  if (cdpPort) {
    // CDP 共享模式：连主控 chrome，用默认 context（带登录态），只新开 tab
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
    _ctx = browser.contexts()[0] || await browser.newContext();
    _page = await _ctx.newPage();
    _browserRef = browser;
  } else {
    _ctx = await chromium.launchPersistentContext(cfg.browserProfile, {
      channel: cfg.channel,
      headless: cfg.headless,
      viewport: cfg.viewport,
      args: ['--disable-blink-features=AutomationControlled'],
    });
    _page = _ctx.pages()[0] || await _ctx.newPage();
  }

  _page.setDefaultTimeout(25000);
  _page.setDefaultNavigationTimeout(60000);
  return _page;
}

async function closeBrowser() {
  // CDP 模式下只关自己的 tab 与连接，不能关掉主控 chrome（其它 worker 还在用）
  if (process.env.WMS_CDP_PORT) {
    if (_page) await _page.close().catch(() => {});
    if (_browserRef) await _browserRef.close().catch(() => {});
    _page = null; _ctx = null; _browserRef = null;

    // ★ CDP 模式下必须主动退出进程。
    //
    // 为什么：`browser.close()` 只是断开 WebSocket，Node 的事件循环仍被
    // Playwright 的连接句柄占着，进程永不退出。表现是脚本"跑完了但不结束"，
    // 执行器只能靠超时兜底强杀——实测 M F-11-01 卡到 60 分钟后才被判定，
    // wave-idem 更跨夜挂了 20 小时。
    //
    // 为什么默认不退出：单独手工跑脚本时要保持进程活着看日志。
    // 只有执行器（run-manifest.js）通过 WMS_EXIT_ON_CLOSE=1 显式要求时才退。
    if (process.env.WMS_EXIT_ON_CLOSE === '1') {
      // 给 stdout 一点时间 flush，避免最后几行日志被吞掉
      setTimeout(() => process.exit(0), 300);
    }
    return;
  }
  if (_ctx && !_ctx.isClosed()) await _ctx.close().catch(() => {});
  _ctx = null; _page = null;
}

/**
 * 用 storage.json（cookies + localStorage + sessionStorage）注入登录态。
 * 快照格式兼容 Playwright storageState 与项目 pc-storage-*.json。
 */
async function restoreLogin() {
  const cfg = loadConfig();
  const page = await getPage();
  if (!fs.existsSync(cfg.storageSnapshot)) {
    return { restored: false, reason: 'storage 快照不存在: ' + cfg.storageSnapshot };
  }
  const snap = JSON.parse(fs.readFileSync(cfg.storageSnapshot, 'utf8'));

  if (Array.isArray(snap.cookies) && snap.cookies.length) {
    const cookies = snap.cookies.map(c => ({
      name: c.name, value: c.value, domain: c.domain, path: c.path || '/',
      expires: typeof c.expires === 'number' ? c.expires : -1,
      httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: c.sameSite || 'Lax',
    })).filter(c => c.domain && !/bing\.com|clarity\.ms|google/.test(c.domain));
    await _ctx.addCookies(cookies).catch(() => {});
  }

  await page.goto(cfg.baseUrl + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  const ls = snap.localStorage || (Array.isArray(snap.origins) ? null : {});
  if (ls) {
    await page.evaluate((s) => {
      for (const [k, v] of Object.entries(s.localStorage || {})) {
        try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) {}
      }
      for (const [k, v] of Object.entries(s.sessionStorage || {})) {
        try { sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) {}
      }
    }, snap).catch(() => {});
  }
  // Playwright storageState 形态
  if (Array.isArray(snap.origins)) {
    for (const o of snap.origins) {
      const items = o.localStorage || [];
      if (!items.length) continue;
      await page.goto(o.origin, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.evaluate((arr) => {
        for (const it of arr) { try { localStorage.setItem(it.name, it.value); } catch (e) {} }
      }, items).catch(() => {});
    }
  }

  return { restored: true, cookies: (snap.cookies || []).length };
}

/**
 * 通过左侧菜单导航到目标页。
 * 必须走菜单：直接 goto 业务路由会停在欢迎页/登录页。
 *
 * 组件库是 ztocwst-*（antd 定制），菜单项是 li.ztocwst-ant-menu-item。
 * 一级菜单点击后展开二级，二级项才带真实路由。
 * @param {string[]} menuPath 例如 ['出库','出库计划'] 或 ['配置','配货模式']
 */
async function gotoMenu(menuPath, opts = {}) {
  const cfg = loadConfig();
  const page = await getPage();
  const chain = Array.isArray(menuPath) ? menuPath : [menuPath];

  await closeOverlays(page);
  await page.goto(cfg.baseUrl + cfg.entryPath, { waitUntil: 'domcontentloaded' });
  // 菜单异步渲染，必须等容器出现再点，否则会误报「菜单未找到」
  await page.waitForSelector('li.ztocwst-ant-menu-item, [role=menuitem]', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(opts.settle || 2500);

  for (let i = 0; i < chain.length; i++) {
    const name = chain[i];
    const isLast = i === chain.length - 1;
    const re = new RegExp('^\\s*' + escapeRe(name) + '\\s*$');
    let target = menuItemLocator(page, re);

    if (!(await target.count())) {
      // 兜底：包含匹配（文案可能带空格或角标）
      target = page.locator('li.ztocwst-ant-menu-item, [role=menuitem]')
        .filter({ hasText: name }).first();
    }
    if (!(await target.count())) {
      const hint = await page.locator('li.ztocwst-ant-menu-item, [role=menuitem]')
        .evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 40))
        .catch(() => []);
      throw new Error(
        `菜单未找到: ${chain.slice(0, i + 1).join(' > ')}（当前 URL=${page.url()}）`
        + `\n可用一级菜单: ${JSON.stringify(hint)}`
      );
    }
    await target.scrollIntoViewIfNeeded().catch(() => {});
    await target.click({ force: true }).catch(async () => { await target.click(); });
    await page.waitForTimeout(isLast ? (opts.settle || 3000) : 1600);
  }
  await page.waitForTimeout(600);
  return { url: page.url(), menuPath: chain };
}

/** 菜单项定位：优先 li 层级（span/a 会命中内层，点击不稳定） */
function menuItemLocator(page, re) {
  return page.locator('li.ztocwst-ant-menu-item:visible, li.ant-menu-item:visible, [role=menuitem]:visible')
    .filter({ hasText: re }).first();
}

function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** 关闭可能遮挡操作的 drawer/modal/popover */
async function closeOverlays(page) {
  const p = page || await getPage();
  for (let i = 0; i < 3; i++) {
    const on = await p.locator('.ant-modal:visible, .ant-drawer:visible').count().catch(() => 0);
    if (!on) break;
    await p.keyboard.press('Escape').catch(() => {});
    await p.waitForTimeout(250);
    const close = p.locator('.ant-modal-close:visible, .ant-drawer-close:visible').last();
    if (await close.count()) await close.click({ force: true }).catch(() => {});
    await p.waitForTimeout(350);
  }
}

module.exports = { getPage, closeBrowser, restoreLogin, gotoMenu, closeOverlays, escapeRe };
