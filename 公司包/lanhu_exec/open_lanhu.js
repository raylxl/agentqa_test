/**
 * open_lanhu.js — 打开可视化浏览器并访问蓝湖（供人工/采集前确认）
 * 用法：CDP_PORT=9334 node open_lanhu.js
 * 产出：out/_open_lanhu.json（url/title/frames/tree/截图路径）
 */
const path = require('path');
const fs = require('fs');
const { connectBrowser, getLanhuPages } = require('./browser_utils');
const { resolveLanhuUrl } = require('./config_loader');

const OUT_DIR = path.join(__dirname, 'out');
const SHOT = path.join(OUT_DIR, '_open_lanhu.png');

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await connectBrowser();
  let pages = await getLanhuPages(browser);
  let page;
  if (pages.length) {
    page = pages[0];
    console.log('[open] 复用已有蓝湖页签: ' + page.url().slice(0, 90));
  } else {
    const url = resolveLanhuUrl();
    if (!url) { console.error('[open] 无蓝湖地址（lanhu_config.json 缺失）'); process.exit(2); }
    page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('[open] 新开页签: ' + url);
  }
  await page.bringToFront().catch(() => {});
  await page.waitForTimeout(6000);
  // 等原型帧
  let frames = [];
  for (let i = 0; i < 20; i++) {
    frames = page.frames().filter(f => /axure|prototype|lanhu/i.test(f.url()));
    if (frames.length) break;
    await page.waitForTimeout(1000);
  }
  const treeCnt = await page.evaluate(() => document.querySelectorAll('.tree-item-wrapper').length).catch(() => 0);
  const title = await page.title().catch(() => '');
  await page.screenshot({ path: SHOT, fullPage: false }).catch(e => console.log('[open] 截图失败 ' + e.message));
  const res = {
    url: page.url(), title, axureFrames: frames.map(f => f.url().slice(0, 120)),
    treeItems: treeCnt, shot: SHOT
  };
  fs.writeFileSync(path.join(OUT_DIR, '_open_lanhu.json'), JSON.stringify(res, null, 2), 'utf8');
  console.log('[open] title=' + title);
  console.log('[open] axure frames=' + frames.length);
  console.log('[open] tree items=' + treeCnt);
  console.log('[open] 截图=' + SHOT);
  process.exit(0);
})().catch(e => { console.error('[open] FATAL ' + e.message); process.exit(1); });
