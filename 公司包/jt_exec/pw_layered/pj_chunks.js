/**
 * pj_chunks.js — 列出点新增后新加载的 phecda chunk（找 quoteEdit 组件包）
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 15; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) { if (fr.url().includes('basePrice1')) { f = fr; break; } }
    if (f) break;
  }
  await f.locator('button:has-text("新增")').first().click().catch(() => {});
  await new Promise(r => setTimeout(r, 6000));
  const js = await f.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(u => /\.js($|\?)/.test(u))).catch(() => []);
  console.log(js.filter(u => u.includes('phecda-web')).join('\n'));
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
