/**
 * pj_fetch_a1.js — 确认 PJTEST-A1 落地 + 抓完整数据结构（createBase 模板）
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
  const res = await f.evaluate(async () => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/quote/getBaseQuoteList', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify({ quoteName: 'PJTEST', pageNo: 1, pageSize: 10 })
    });
    return await r.text();
  }).catch(e => 'ERR:' + String(e).slice(0, 50));
  let j = null;
  try { j = JSON.parse(res); } catch (e) {}
  if (j && j.result) {
    const total = j.result.total;
    const items = j.result.items || j.result.data || [];
    console.log('total:', total);
    if (items.length) {
      console.log('A1 完整结构模板:');
      console.log(JSON.stringify(items[0], null, 1).slice(0, 2600));
    }
  } else {
    console.log('原始响应:', String(res).slice(0, 300));
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
