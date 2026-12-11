// dump 全部原型树菜单名（写 out/_all_menus.txt）
const path = require('path');
const fs = require('fs');
const { connectBrowser, getLanhuPages, enterPrototype } = require('./browser_utils');

(async () => {
  const browser = await connectBrowser();
  let pages = await getLanhuPages(browser);
  let page = pages[0] || null;
  let opened;
  if (!page) {
    const { resolveLanhuUrl } = require('./config_loader');
    const url = resolveLanhuUrl();
    const ctx = browser.contexts()[0] || await browser.newContext();
    page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3500);
    await enterPrototype(page);
    opened = page;
  }
  const names = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.tree-item-wrapper')).map(e => e.textContent.trim()).filter(Boolean));
  const outDir = path.join(__dirname, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '_all_menus.txt'), names.join('\n'));
  console.log('TOTAL=' + names.length);
  console.log(names.join('\n'));
  if (opened) { try { await opened.close(); } catch (e) {} }
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
