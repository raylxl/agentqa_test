/**
 * pj_add_nav.js — 9334 实测：点新增观察页签/路由变化（找 ADD 章真实入口）
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 20; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) {
      if (fr.url().includes('basePrice1') && await fr.locator('button:has-text("新增")').count().catch(() => 0)) { f = fr; break; }
    }
    if (f) break;
  }
  if (!f) { console.log('no btn'); process.exit(0); }
  await f.locator('button:has-text("新增")').first().click();
  await new Promise(r => setTimeout(r, 5000));
  console.log('主页 URL:', String(await p.url()).slice(0, 90));
  for (const pg of b.contexts()[0].pages()) {
    console.log('tab:', String(await pg.url()).slice(0, 90));
  }
  const txt = await p.evaluate(() => document.body ? document.body.innerText.slice(0, 300) : '').catch(() => '');
  console.log('主页 body:', String(txt).replace(/\n/g, '⏎').slice(0, 220));
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
