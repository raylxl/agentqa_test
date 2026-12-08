/**
 * pj_add_form.js — 9334 实测：点新增后查各 phecda frame 的表单形态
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
  await new Promise(r => setTimeout(r, 6000));
  for (const fr of p.frames()) {
    const u = fr.url();
    if (u.includes('phecda')) {
      const hasForm = await fr.locator('.el-form').count().catch(() => 0);
      const labels = await fr.locator('.el-form-item__label').allInnerTexts().catch(() => []);
      console.log('frame:', u.slice(0, 70), '| el-form数:', hasForm, '| 标签:', labels.slice(0, 16).join('/'));
    }
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
