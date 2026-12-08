/**
 * pj_api_probe.js — 派件费 R1 接口契约探测：监听一次真实查询请求（方法/URL/头），再 GET 试探
 */
const cdp = require('./cdp_pool.js');
const { chromium } = require('playwright');
(async () => {
  const inst = await cdp.ensureExecPortExclusive({ purpose: '派件费R1契约探测' });
  const port = inst.port;
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + port, { timeout: 8000 });
  const page = await b.contexts()[0].newPage();
  await page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const reqs = [];
  page.on('request', r => { if (r.url().includes('getBaseQuoteList')) reqs.push({ m: r.method(), u: r.url().slice(0, 120) }); });
  await new Promise(r => setTimeout(r, 18000));
  for (const f of page.frames()) {
    const btn = f.locator('button:has-text("查询")').first();
    if (await btn.count()) { await btn.click().catch(() => {}); break; }
  }
  await new Promise(r => setTimeout(r, 6000));
  console.log('捕获请求:', JSON.stringify(reqs, null, 1));
  const body = await page.evaluate(async () => {
    const r = await fetch('/phecda/api/quote/getBaseQuoteList?current=1&size=10', { method: 'GET' });
    const t = await r.text();
    return { status: r.status, head: t.slice(0, 200) };
  }).catch(e => ({ err: String(e).slice(0, 60) }));
  console.log('GET 试探:', JSON.stringify(body));
  await page.close();
  await b.close();
  cdp.removeLock(port);
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });
