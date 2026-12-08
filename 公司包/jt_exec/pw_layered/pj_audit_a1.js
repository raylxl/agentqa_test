/**
 * pj_audit_a1.js — 对照试验：UI 全字段建的 A1（id=334984）过审
 * 若 A1 也 S202 → 接口调用环境问题；若 A1 过 → 造数体缺字段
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
  const r = await f.evaluate(async () => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const resp = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/quote/baseQuoteAuditPass', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify({ quoteIds: [334984] })
    });
    return await resp.text();
  });
  console.log('A1 过审响应:', r.slice(0, 250));
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 50)); process.exit(1); });
