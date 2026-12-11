/**
 * 清理后终态核查：当前全量 + DF 关键证据是否仍在 + 受限记录完整清单
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const OUT = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence/存量快照_清理前';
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

  // 全量抓取
  const map = new Map();
  let total0 = null, pno = 0, zs = 0;
  while (pno < 40 && zs < 2) {
    pno++;
    const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: pno, pageSize: 100 }));
    const recs = q.data.items || [];
    if (total0 === null) total0 = q.data.total;
    let add = 0;
    for (const r of recs) { const k = r.quoteCode || r.id; if (!map.has(k)) { map.set(k, r); add++; } }
    console.log(`  p${pno}: ${recs.length} 条, 新增 ${add}, 累计 ${map.size}, total ${q.data.total}`);
    zs = add === 0 ? zs + 1 : 0;
    if (!recs.length) break;
  }
  const recs = Array.from(map.values());

  // 统计
  const now = Date.now();
  const dist = {};
  for (const r of recs) {
    const k = `auditStatus=${r.auditStatus} | ${r.costCode}→${r.settFlow} | ${(r.startDate || 0) <= now ? '已开始' : '未开始'}`;
    dist[k] = (dist[k] || 0) + 1;
  }
  console.log(`\n=== 终态：total=${total0} 唯一=${recs.length} ===`);
  Object.entries(dist).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));

  // DF 关键证据是否仍在
  const dfCodes = ['PTF092157', 'PTF092158', 'PTF092140', 'PTF092000', 'PTF092571', 'PTF092572', 'PTF092573', 'PTF092574'];
  const codes = new Set(recs.map(r => r.quoteCode));
  console.log('\n=== DF 关键证据存续 ===');
  for (const c of dfCodes) console.log(`  ${c}: ${codes.has(c) ? '✅ 仍在（证据可复现）' : '❌ 已删（依赖快照）'}`);

  // 残留清单
  const residual = recs.map(r => ({
    id: r.id, quoteCode: r.quoteCode, quoteName: r.quoteName,
    costCode: r.costCode, costName: r.costName, settFlow: r.settFlow, settFlowName: r.settFlowName,
    auditStatus: r.auditStatus, auditBy: r.auditBy, createBy: r.createBy,
    dateRange: r.dateRange, startDate: r.startDate, endDate: r.endDate,
    started: (r.startDate || 0) <= now,
  }));

  fs.writeFileSync(path.join(OUT, '终态_清理后全量.json'), JSON.stringify({
    at: new Date().toISOString(), total0, uniq: recs.length, residual,
  }, null, 2));
  console.log(`\n落盘: 终态_清理后全量.json（${residual.length} 条）`);

  // 受限条件复核
  const blocked = residual.filter(r => r.auditStatus === 1 && r.started);
  const others = residual.filter(r => !(r.auditStatus === 1 && r.started));
  console.log(`\n=== 受限条件复核 ===`);
  console.log(`  auditStatus=1 且 已开始生效: ${blocked.length} 条（预测不可删）`);
  console.log(`  其它: ${others.length} 条（预测可删）`);
  if (others.length) {
    console.log('  其它明细（应可删，需补删）:');
    others.slice(0, 20).forEach(r => console.log(`    id=${r.id} ${r.quoteCode} st=${r.auditStatus} started=${r.started} ${r.dateRange}`));
  }
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
