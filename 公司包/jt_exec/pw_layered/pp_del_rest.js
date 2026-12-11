const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);
  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });
  const detail = async id => { try { const d = JSON.parse(await call(''+'/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; } };
  const ids = [92776, 92775, 92482, 92480];
  for (const id of ids) {
    const rec = await detail(id);
    if (!rec) { console.log(`  ${id} 不存在`); continue; }
    const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [id] }));
    await sleep(1200);
    const aft = await detail(id).catch(() => null);
    console.log(`  ${id} ${rec.quoteCode} st=${rec.auditStatus} ${rec.dateRange} → code=${del.code} msg=${String(del.message||'').slice(0,40)} | ${aft ? '仍存在' : '已删 ✅'}`);
  }
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
