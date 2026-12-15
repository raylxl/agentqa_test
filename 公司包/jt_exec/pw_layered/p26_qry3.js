/**
 * p26_qry3.js — QRY 章 补跑：QRY-02（生效三态）+ QRY-07（区间交集，毫秒参数）
 */
const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o) { fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: AT(), run_id: RUN, channel: 'api', detail, evidence });
  console.log(`[${status}] ${id} — ${detail.slice(0, 140)}`);
}
const fmt = d => d.toISOString().slice(0, 10);
const D0 = 24 * 3600 * 1000;
const today = new Date('2026-12-15T00:00:00');
const day = n => fmt(new Date(today.getTime() + n * D0));
const ms = d => new Date(d + 'T00:00:00').getTime();
const idsOf = q => ((q.data && q.data.items) || []).map(x => x.id);

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const made = [];

  // ---- QRY-02 生效状态三态（逐条独立键，避开残留 92896/92899 的键）----
  try {
    const nm = `P26Q8生效02${TS}`;
    // A 未生效：未来窗（不同客户A/仓1/特空）
    const a = await L.mkQuote(call, nm + 'A', {
      costCode: 'W80', settFlow: 360, specialAttributes: null,
      customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172',
      businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓',
      operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓',
      start: day(60), end: day(70) });
    // B 生效中：覆盖今天。用与残留不同的键：客户 A + 仓1 + 特空 + W80/360
    const bb = await L.mkQuote(call, nm + 'B', {
      costCode: 'W80', settFlow: 360, specialAttributes: '1',
      customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172',
      businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓',
      operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓',
      start: day(-10), end: day(10) });
    // C 已失效：过去窗（客户C/仓3/特空 W70/370）
    const cc = await L.mkQuote(call, nm + 'C', {
      costCode: 'W70', settFlow: 370, specialAttributes: null,
      customerCode: 'Q20261107011', customerName: '陆潇雷上海金山仓客户三',
      businessWhCode: 'L230304', businessWhName: '陆潇雷上海金山仓',
      operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓',
      start: day(-60), end: day(-50) });
    [a, bb, cc].forEach(r => r.row && made.push(r.row.id));
    console.log('made:', [a, bb, cc].map(r => r.row ? r.row.id : JSON.stringify(r.resp).slice(0, 90)).join(' | '));
    // 三条过审
    for (const r of [a.row, bb.row, cc.row]) { if (r) { await L.audit(call, [r.id], 1); await L.sleep(700); } }
    const idA = a.row.id, idB = bb.row.id, idC = cc.row.id;
    // 列表里看 efficientStatus（detail 没有该字段）
    const qAll = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const rows = (qAll.data && qAll.data.items) || [];
    const byId = i => rows.find(x => x.id === i) || {};
    const eA = byId(idA).efficientStatus, eB = byId(idB).efficientStatus, eC = byId(idC).efficientStatus;
    console.log('eff:', eA, eB, eC);
    const qA = await L.qry(call, { quoteName: nm, efficientStatus: eA, pageSize: 50 });
    const qB = await L.qry(call, { quoteName: nm, efficientStatus: eB, pageSize: 50 });
    const qC = await L.qry(call, { quoteName: nm, efficientStatus: eC, pageSize: 50 });
    const ok = idsOf(qA).length === 1 && idsOf(qA)[0] === idA && idsOf(qB).length === 1 && idsOf(qB)[0] === idB && idsOf(qC).length === 1 && idsOf(qC)[0] === idC;
    tc('TC-QRY-02', ok ? 'PASS' : 'FAIL',
      `三态互斥：未生效=${idsOf(qA).length}(应1,id=${idA},e=${eA}) 生效中=${idsOf(qB).length}(应1,id=${idB},e=${eB}) 已失效=${idsOf(qC).length}(应1,id=${idC},e=${eC})`,
      { enum: { un: eA, ing: eB, exp: eC }, hits: { un: idsOf(qA), ing: idsOf(qB), exp: idsOf(qC) }, dr: rows.map(x => ({ id: x.id, e: x.efficientStatus, dr: x.dateRange })) });
  } catch (e) { tc('TC-QRY-02', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // ---- QRY-07 区间交集（毫秒参数）----
  try {
    const nm = `P26Q8区间07${TS}`;
    const a = await L.mkQuote(call, nm, {
      costCode: 'W80', settFlow: 360, specialAttributes: null,
      customerCode: 'Q20261107011', customerName: '陆潇雷上海金山仓客户三',
      businessWhCode: 'L230304', businessWhName: '陆潇雷上海金山仓',
      operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓',
      start: '2027-03-01', end: '2027-03-31' });
    if (a.row) made.push(a.row.id);
    const idA = a.row.id;
    const qs = [];
    for (const [s, e] of [['2027-03-15', '2027-04-15'], ['2027-04-01', '2027-04-30'], ['2027-03-31', '2027-03-31']]) {
      const q = await L.qry(call, { quoteName: nm, startDate: ms(s), endDate: ms(e) + 86399000, pageSize: 50 });
      qs.push({ s, e, total: (q.data || {}).total, hit: ((q.data && q.data.items) || []).some(x => x.id === idA) });
    }
    const ok = qs[0].hit === true && qs[1].hit === false && qs[2].hit === true;
    tc('TC-QRY-07', ok ? 'PASS' : 'FAIL',
      `交叠窗[03-15~04-15]命中=${qs[0].hit}(应1) 不相交[04-01~04-30]命中=${qs[1].hit}(应0) 边界同日[03-31]命中=${qs[2].hit}(应1)`,
      { windows: qs, row: { id: idA, dr: a.row.dateRange } });
  } catch (e) { tc('TC-QRY-07', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // 清理：过审+生效中删不掉 → 驳回后再删（实测驳回后仍不可删，此处尽力）
  const uniq = [...new Set(made)];
  for (const id of uniq) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    if (!d.data) continue;
    if (d.data.auditStatus === 1) { await L.audit(call, [id], 2); await L.sleep(600); }
  }
  for (let i = 0; i < uniq.length; i += 5) await L.del(call, uniq.slice(i, i + 5));
  console.log('cleanup attempted:', uniq.length);
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'QRY-wrap2' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
