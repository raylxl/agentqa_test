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

  const rec = JSON.parse(fs.readFileSync('/tmp/target_rec.json', 'utf8'));
  console.log('目标:', rec.id, rec.quoteCode, 'auditStatus=', rec.auditStatus);

  const tries = [
    ['auditIds+status0', { auditIds: [rec.id], auditStatus: 0 }],
    ['auditIds+status0+type', { auditIds: [rec.id], auditStatus: 0, auditType: 'REJECT' }],
    ['auditIds+status2', { auditIds: [rec.id], auditStatus: 2 }],
    ['auditIds-only', { auditIds: [rec.id] }],
    ['auditIds+status0+remark', { auditIds: [rec.id], auditStatus: 0, auditRemark: '测试数据清理' }],
  ];
  for (const [n, body] of tries) {
    const r = await call('/phecda/api/cwbms/quotePlatformFee/audit', body);
    console.log(`  ${n} → ${r.slice(0, 250)}`);
    await sleep(1000);
    const q2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 5 }));
    const still = q2.data.items.find(x => x.id === rec.id);
    console.log(`     复核: ${still ? 'auditStatus=' + still.auditStatus : '已消失'}`);
    if (still && still.auditStatus !== 1) { console.log('     >>> 状态已变'); break; }
  }
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
