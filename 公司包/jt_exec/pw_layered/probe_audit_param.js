const { chromium } = require('playwright');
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

  const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 5 }));
  const rec = q.data.items[0];
  console.log('目标:', JSON.stringify({ id: rec.id, code: rec.quoteCode, name: rec.quoteName, auditStatus: rec.auditStatus }));
  fs=require('fs');
  fs.writeFileSync('/tmp/target_rec.json', JSON.stringify(rec, null, 2));

  const tries = [
    ['ids+status0', { ids: [rec.id], auditStatus: 0 }],
    ['id+status0', { id: rec.id, auditStatus: 0 }],
    ['quoteIds+status0', { quoteIds: [rec.id], auditStatus: 0 }],
    ['list+status0', { idList: [rec.id], auditStatus: 0 }],
  ];
  for (const [n, body] of tries) {
    const r = await call('/phecda/api/cwbms/quotePlatformFee/audit', body);
    console.log(`  ${n} → ${r.slice(0, 220)}`);
    await sleep(900);
    const q2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 5 }));
    const still = q2.data.items.find(x => x.id === rec.id);
    console.log(`     复核: ${still ? 'auditStatus=' + still.auditStatus : '已消失'}`);
    if (still && still.auditStatus === 0) { console.log('     >>> 反审核成功，参数已知'); break; }
  }
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
