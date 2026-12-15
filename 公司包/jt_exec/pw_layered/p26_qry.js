/**
 * p26_qry.js — 26 条无效待重跑 · QRY 章 7 条（QRY-01/02/03/04/05/07/08）
 * R10 质疑门定性：造数缺失（借库内基线）、断言永真、规格失真
 * 本轮修正：按册结构造数（客户/仓用系统真实值等价替换，册定 TESTQ8A 等系统不存在）
 * 系统日期 = 2026-12-15（册假设 2027-08-10，按实际 today 构造等价窗）
 */
const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';

const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o) { fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: AT(), run_id: RUN, channel: 'api', detail, evidence });
  console.log(`[${status}] ${id} — ${detail.slice(0, 130)}`);
}

// 造数替身（册定值 → 系统真实值）
const C = { A: { code: 'CE2EMWVI5SX8', name: '契约自测客户172' }, B: { code: 'Q20261107002', name: '陆潇雷上海青浦仓客户三' }, Cc: { code: 'Q20261107011', name: '陆潇雷上海金山仓客户三' } };
const BIZ = { 1: { code: 'ZTOCD001', name: '成都直营仓' }, 2: { code: 'L230302', name: '陆潇雷上海青浦仓' }, 3: { code: 'L230304', name: '陆潇雷上海金山仓' } };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };

// 造数统一窗（按 today 2026-12-15 构造三态）
const TODAY = new Date();
const D0 = 24 * 3600 * 1000;
const fmt = d => d.toISOString().slice(0, 10);
const T0 = new Date(TODAY.getTime());            // today
const PAST_A = fmt(new Date(T0.getTime() - 40 * D0)); // 已失效窗起
const PAST_B = fmt(new Date(T0.getTime() - 10 * D0)); // 已失效窗止
const NOW_A = fmt(new Date(T0.getTime() - 10 * D0));  // 生效中窗起
const NOW_B = fmt(new Date(T0.getTime() + 10 * D0));  // 生效中窗止
const FUT_A = fmt(new Date(T0.getTime() + 20 * D0));  // 未生效窗起
const FUT_B = fmt(new Date(T0.getTime() + 40 * D0));  // 未生效窗止
const BOUND_A = fmt(T0);                              // 边界日=今天

const base = (o) => Object.assign({
  costCode: 'W80', settFlow: 360, specialAttributes: null,
  customerCode: C.A.code, customerName: C.A.name,
  businessWhCode: BIZ[1].code, businessWhName: BIZ[1].name,
  operateWhCode: OP.code, operateWhName: OP.name,
}, o);

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const made = [];   // 造数 id 便于清理
  const del = async ids => { if (ids.length) await L.del(call, ids); };

  const auditRow = async (id, st) => { const r = await L.audit(call, [id], st); return r; };

  // ================= QRY-01 审核状态筛选三值命中 + 默认全部 =================
  try {
    const nm = `P26Q8审核01${TS}`;
    // 01A 未审核；01B 已审核（过审）；01C 已驳回
    const a = await L.mkQuote(call, nm + 'A', base({ start: NOW_A, end: NOW_B, remark: 'P26Q8审核01' }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: NOW_A, end: NOW_B, remark: 'P26Q8审核01' }));
    const cc = await L.mkQuote(call, nm + 'C', base({ costCode: 'W70', settFlow: 370, customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: NOW_A, end: NOW_B, remark: 'P26Q8审核01' }));
    if (a.row) made.push(a.row.id); if (bb.row) made.push(bb.row.id); if (cc.row) made.push(cc.row.id);
    // 01B 过审, 01C 驳回
    const ra = await auditRow(bb.row.id, 1); await L.sleep(1200);
    const rc = await auditRow(cc.row.id, 2); await L.sleep(1200);
    const idA = a.row.id, idB = bb.row.id, idC = cc.row.id;
    // 三态筛选（按名称 + auditStatus）
    const f0 = await L.qry(call, { quoteName: nm, auditStatus: 0, pageSize: 50 });
    const f1 = await L.qry(call, { quoteName: nm, auditStatus: 1, pageSize: 50 });
    const f2 = await L.qry(call, { quoteName: nm, auditStatus: 2, pageSize: 50 });
    const fAll = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const ids = q => ((q.data && q.data.items) || []).map(x => x.id);
    const ok0 = ids(f0).length === 1 && ids(f0)[0] === idA;
    const ok1 = ids(f1).length === 1 && ids(f1)[0] === idB;
    const ok2 = ids(f2).length === 1 && ids(f2)[0] === idC;
    const okAll = ids(fAll).length === 3 && [idA, idB, idC].every(i => ids(fAll).includes(i));
    tc('TC-QRY-01', (ok0 && ok1 && ok2 && okAll) ? 'PASS' : 'FAIL',
      `三值互斥命中：筛未审核=${ids(f0).length}(应1,id=${idA}),筛通过=${ids(f1).length}(应1,id=${idB}),筛驳回=${ids(f2).length}(应1,id=${idC}),默认全部=${ids(fAll).length}(应3)`,
      { ids: { idA, idB, idC }, filters: { un: ids(f0), pass: ids(f1), rej: ids(f2), all: ids(fAll) }, auditResp: [ra.statusCode || ra.code, rc.statusCode || rc.code], rows: [a.row && a.row.quoteCode, bb.row && bb.row.quoteCode, cc.row && cc.row.quoteCode] });
  } catch (e) { tc('TC-QRY-01', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ================= QRY-02 生效状态三态命中 =================
  try {
    const nm = `P26Q8生效02${TS}`;
    // 02A 未生效（未来窗）；02B 生效中（跨 today）；02C 已失效（过去窗）
    const a = await L.mkQuote(call, nm + 'A', base({ start: FUT_A, end: FUT_B, remark: 'P26Q8生效02' }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: NOW_A, end: NOW_B, remark: 'P26Q8生效02' }));
    const cc = await L.mkQuote(call, nm + 'C', base({ costCode: 'W70', settFlow: 370, specialAttributes: '1', customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: PAST_A, end: PAST_B, remark: 'P26Q8生效02' }));
    if (a.row) made.push(a.row.id); if (bb.row) made.push(bb.row.id); if (cc.row) made.push(cc.row.id);
    // 三条都过审 → 生效状态才有意义
    for (const r of [a.row, bb.row, cc.row]) { if (r) { await auditRow(r.id, 1); await L.sleep(900); } }
    const idA = a.row.id, idB = bb.row.id, idC = cc.row.id;
    // 三态筛（efficientStatus 枚举：未生效2/生效中1/已失效0 实测序，用记录值而非猜）
    const qE = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const allRows = (qE.data && qE.data.items) || [];
    const byId = id => allRows.find(x => x.id === id) || {};
    // 直接读行上的 efficientStatus 作为枚举实证
    const eA = byId(idA).efficientStatus, eB = byId(idB).efficientStatus, eC = byId(idC).efficientStatus;
    const qA = await L.qry(call, { quoteName: nm, efficientStatus: eA, pageSize: 50 });
    const qB = await L.qry(call, { quoteName: nm, efficientStatus: eB, pageSize: 50 });
    const qC = await L.qry(call, { quoteName: nm, efficientStatus: eC, pageSize: 50 });
    const ids = q => ((q.data && q.data.items) || []).map(x => x.id);
    const okA = ids(qA).length === 1 && ids(qA)[0] === idA;
    const okB = ids(qB).length === 1 && ids(qB)[0] === idB;
    const okC = ids(qC).length === 1 && ids(qC)[0] === idC;
    tc('TC-QRY-02', (okA && okB && okC) ? 'PASS' : 'FAIL',
      `三态互斥：未生效=${ids(qA).length}(应1,id=${idA},e=${eA}),生效中=${ids(qB).length}(应1,id=${idB},e=${eB}),已失效=${ids(qC).length}(应1,id=${idC},e=${eC})`,
      { enum: { 未生效: eA, 生效中: eB, 已失效: eC }, hits: { un: ids(qA), ing: ids(qB), exp: ids(qC) }, windows: { un: [FUT_A, FUT_B], ing: [NOW_A, NOW_B], exp: [PAST_A, PAST_B] }, range: allRows.map(x => ({ id: x.id, eff: x.efficientStatus, dateRange: x.dateRange })) });
  } catch (e) { tc('TC-QRY-02', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ================= QRY-03 生效状态边界日当天落入生效中 =================
  try {
    const nm = `P26Q8边界03${TS}`;
    // 生效日=今天
    const a = await L.mkQuote(call, nm, base({ start: BOUND_A, end: fmt(new Date(T0.getTime() + 15 * D0)), remark: 'P26Q8边界03' }));
    if (a.row) made.push(a.row.id);
    await auditRow(a.row.id, 1); await L.sleep(1000);
    const idA = a.row.id;
    const qAll = await L.qry(call, { quoteName: nm, pageSize: 20 });
    const row = ((qAll.data && qAll.data.items) || [])[0] || {};
    const e = row.efficientStatus;
    // 生效中 = 1（实测枚举）；筛该值应命中该行
    const qIng = await L.qry(call, { quoteName: nm, efficientStatus: 1, pageSize: 20 });
    const qUn = await L.qry(call, { quoteName: nm, efficientStatus: 2, pageSize: 20 });
    const ids = q => ((q.data && q.data.items) || []).map(x => x.id);
    const okIng = ids(qIng).includes(idA);
    const okUn = !ids(qUn).includes(idA);
    tc('TC-QRY-03', (okIng && okUn) ? 'PASS' : 'FAIL',
      `边界日=今天(生效${BOUND_A})：行 efficientStatus=${e}(应=1生效中)；筛生效中命中=${okIng}/筛未生效不命中=${okUn}`,
      { boundDate: BOUND_A, rowEff: e, ingHits: ids(qIng), unHits: ids(qUn), row: { id: idA, dateRange: row.dateRange, eff: e } });
  } catch (e) { tc('TC-QRY-03', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ================= QRY-04 报价编码模糊匹配 =================
  try {
    const nm = `P26Q8编码04${TS}`;
    const a = await L.mkQuote(call, nm + 'A', base({ customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: NOW_A, end: NOW_B, remark: 'P26Q8编码04' }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: NOW_A, end: NOW_B, remark: 'P26Q8编码04' }));
    if (a.row) made.push(a.row.id); if (bb.row) made.push(bb.row.id);
    const codeA = a.row.quoteCode, codeB = bb.row.quoteCode;
    // 取 A 的中间两位
    const mid = codeA.slice(Math.floor(codeA.length / 2) - 1, Math.floor(codeA.length / 2) + 1);
    const qM = await L.qry(call, { quoteCode: mid, pageSize: 100 });
    const items = (qM.data && qM.data.items) || [];
    const hitA = items.some(x => x.id === a.row.id);
    const hitB = items.some(x => x.id === bb.row.id);
    // 排除断言：B 的编码不包含 mid 时不应命中
    const bHasMid = codeB.includes(mid);
    const ok = hitA && (bHasMid || !hitB);
    tc('TC-QRY-04', ok ? 'PASS' : 'FAIL',
      `取A编码中段"${mid}"模糊查：total=${items.length}；含A=${hitA}；B是否含该子串=${bHasMid}→B命中=${hitB}（排除断言=${bHasMid ? 'B含子串应命中' : 'B不应命中'}）`,
      { codeA, codeB, mid, total: items.length, hitA, hitB, bHasMid, sample: items.slice(0, 5).map(x => ({ id: x.id, code: x.quoteCode, name: x.quoteName })) });
  } catch (e) { tc('TC-QRY-04', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ================= QRY-05 报价名称模糊匹配 =================
  try {
    const nm = `P26Q8名称05${TS}`;
    const a = await L.mkQuote(call, nm + 'A', base({ customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: NOW_A, end: NOW_B, remark: 'P26Q8名称05' }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, specialAttributes: '1', customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: NOW_A, end: NOW_B, remark: 'P26Q8名称05' }));
    if (a.row) made.push(a.row.id); if (bb.row) made.push(bb.row.id);
    const frag = '名称05';
    const qF = await L.qry(call, { quoteName: frag, pageSize: 100 });
    const items = (qF.data && qF.data.items) || [];
    const hitA = items.some(x => x.id === a.row.id);
    const hitB = items.some(x => x.id === bb.row.id);
    // 清空后两条都可见
    const qAll = await L.qry(call, { pageSize: 100 });
    const allIds = ((qAll.data && qAll.data.items) || []).map(x => x.id);
    const bothVisible = allIds.includes(a.row.id) && allIds.includes(bb.row.id);
    const ok = hitA && hitB && bothVisible;
    tc('TC-QRY-05', ok ? 'PASS' : 'FAIL',
      `名称片段"${frag}"模糊查：total=${items.length}；含A=${hitA}、含B=${hitB}；清空后两条均可见=${bothVisible}`,
      { frag, total: items.length, hitA, hitB, bothVisible, names: [a.row.quoteName, bb.row.quoteName] });
  } catch (e) { tc('TC-QRY-05', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ================= QRY-07 生效区间交集三场景 =================
  try {
    const nm = `P26Q8区间07${TS}`;
    // 基准行：生效 2027-03-01 ~ 2027-03-31（册定），此处直接用册窗
    const a = await L.mkQuote(call, nm, base({ customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: '2027-03-01', end: '2027-03-31', remark: 'P26Q8区间07' }));
    if (a.row) made.push(a.row.id);
    const idA = a.row.id;
    const qs = [];
    for (const [s, e] of [['2027-03-15', '2027-04-15'], ['2027-04-01', '2027-04-30'], ['2027-03-31', '2027-03-31']]) {
      const q = await L.qry(call, { quoteName: nm, startDate: s, endDate: e, pageSize: 50 });
      qs.push({ s, e, hit: ((q.data && q.data.items) || []).some(x => x.id === idA), total: ((q.data && q.data.items) || []).length });
    }
    const ok = qs[0].hit === true && qs[1].hit === false && qs[2].hit === true;
    tc('TC-QRY-07', ok ? 'PASS' : 'FAIL',
      `区间交集：交叠窗[03-15,04-15]命中=${qs[0].hit}(应yes)；不相交[04-01,04-30]命中=${qs[1].hit}(应no)；边界同日[03-31,03-31]命中=${qs[2].hit}(应yes)`,
      { windows: qs, row: { id: idA, dateRange: a.row.dateRange } });
  } catch (e) { tc('TC-QRY-07', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ================= QRY-08 多条件组合 AND 交集 =================
  try {
    const nm = `P26Q8组合08${TS}`;
    const a = await L.mkQuote(call, nm + 'A', base({ specialAttributes: '1', start: NOW_A, end: NOW_B, remark: 'P26Q8组合08' }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: NOW_A, end: NOW_B, remark: 'P26Q8组合08' }));
    if (a.row) made.push(a.row.id); if (bb.row) made.push(bb.row.id);
    const idA = a.row.id, idB = bb.row.id;
    // 组合一：6 条件全设
    const q1 = await L.qry(call, { quoteName: nm, settFlow: 360, specialAttributes: '1', customerCode: C.B.code, businessWhCode: BIZ[2].code, auditStatus: 0, pageSize: 50 });
    // 组合二：客户改 TESTQ8B（=C.B）→ 应无结果（因为 8A 的客户是 A），这里用册语义：客户改成 B 的客户
    const q2 = await L.qry(call, { quoteName: nm, settFlow: 360, specialAttributes: '1', customerCode: C.B.code, businessWhCode: BIZ[1].code, auditStatus: 0, pageSize: 50 });
    const i1 = ((q1.data && q1.data.items) || []).map(x => x.id);
    const i2 = ((q2.data && q2.data.items) || []).map(x => x.id);
    // 组合一：仅 8A（6条件 AND）
    const ok1 = i1.length === 1 && i1[0] === idA;
    // 组合二：客户= B 但业务仓=1(成都) 且 8B 的仓是 2 → 交集空 → 0 行
    const ok2 = i2.length === 0;
    tc('TC-QRY-08', (ok1 && ok2) ? 'PASS' : 'FAIL',
      `组合一(6条件AND)命中=${i1.length}(应1=8A,id=${idA})；组合二(客户改B+仓=成都)命中=${i2.length}(应0)`,
      { combo1: i1, combo2: i2, idA, idB, q1req: { settFlow: 360, specialAttributes: '1', customerCode: C.B.code, businessWhCode: BIZ[1].code, auditStatus: 0 } });
  } catch (e) { tc('TC-QRY-08', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // 清理造数
  if (made.length) { const d = await L.del(call, made); console.log('cleanup', made.length, JSON.stringify(d).slice(0, 100)); }
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), cleaned: made.length }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
