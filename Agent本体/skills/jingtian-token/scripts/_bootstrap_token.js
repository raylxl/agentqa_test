/**
 * 鲸天 token 无头引导（jt_token.py 的 L3 兜底，绝不启动本地浏览器）
 *
 * 铁律：全程 headless=True + channel:'chrome'；用 persistent context 复用已登录 profile；
 *      绝不 connectOverCDP 到 9333（那是用户交互主实例，同实例切租户会污染全实例 localStorage）。
 *
 * 输出：stdout 最后一行 TOKEN:<jwt>；失败 RESULT: no-token
 *
 * 用法： node _bootstrap_token.js
 */
const path = require('path');
const fs = require('fs');

let chromium;
try { chromium = require('playwright').chromium; }
catch (_) {
  // 兜底：用个人 ui-automation 里已安装的 playwright
  const pw = 'C:/Users/Administrator/WorkBuddy/2026-10-15-14-37-38/ui-automation/node_modules/playwright';
  try { chromium = require(pw).chromium; }
  catch (e) { console.error('缺 playwright：npm i playwright'); process.exit(1); }
}

const PROFILE_CANDIDATES = [
  'D:/交付物/鲸天测试工作区/.chrome-cdp',
];
const JT = 'http://jt-ll.test.ztoeco.com';
const TOKEN_KEY = 'MICRO_APP_MAIN_TOKEN_KEY';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function pickProfile() {
  for (const p of PROFILE_CANDIDATES) {
    try { if (fs.existsSync(p)) return p; } catch (_) {}
  }
  // 都不存在时新建一个（首跑会走 SSO，需人工介入；不在此处偷偷弹窗）
  return PROFILE_CANDIDATES[0];
}

(async () => {
  const profile = pickProfile();
  console.log('[bootstrap] profile=' + profile);
  fs.mkdirSync(profile, { recursive: true });

  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chrome',
    headless: true,                       // ★ 铁律：绝不有头
    viewport: { width: 1920, height: 1080 },
    ignoreHTTPSErrors: true,
    args: [
      '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForEngagedSites',
    ],
  });

  try {
    const page = ctx.pages()[0] || await ctx.newPage();
    await page.goto(JT + '/welcome', { timeout: 60000, waitUntil: 'networkidle' });
    // welcome 页有长时"资源加载中"，早取必空（2026-12-10 实测）
    await sleep(12000);

    const url = page.url();
    console.log('[bootstrap] url=' + url.slice(0, 120));
    if (/sso\.test\.ztoeco\.com/.test(url)) {
      console.log('RESULT: need-sso（登录态已失效，需用户中通宝盒扫码一次后重跑）');
      process.exit(3);
    }

    let tk = await page.evaluate(k => localStorage.getItem(k), TOKEN_KEY).catch(() => null);
    if (!tk) {
      // 兜底：再等一轮，SPA 首屏可能仍在渲染
      await sleep(8000);
      tk = await page.evaluate(k => localStorage.getItem(k), TOKEN_KEY).catch(() => null);
    }
    if (!tk) {
      console.log('RESULT: no-token');
      process.exit(2);
    }
    const body = (await page.evaluate(() => document.body.innerText).catch(() => '')) || '';
    console.log('[bootstrap] loggedIn=' + (body.includes('预发环境') ? 'yes' : 'no')
      + ' len=' + tk.length);
    console.log('TOKEN:' + tk);
    console.log('RESULT: ok');
  } finally {
    await ctx.close().catch(() => {});
  }
})().catch(e => { console.error('ERR:', e.message); process.exit(1); });
