/**
 * p26_qry2.js — QRY 章 7 条重跑（v2：窗口避开今天，保证可清理；每条用独立窗避免判重）
 * 口径：册定客户/仓在系统不存在 → 等价替换为系统真实客户+归属仓配对
 *      册假设系统日期 2027-08-10 → 实测 today=2026-12-15，三态窗按 today 构造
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

const C = { A: { code: 'CE2EMWVI5SX8', name: '契约自测客户172' }, B: { code: 'Q20261107002', name: '陆潇雷上海青浦仓客户三' }, Cc: { code: 'Q20261107011', name: '陆潇雷上海金山仓客户三' } };
const BIZ = { 1: { code: 'ZTOCD001', name: '成都直营仓' }, 2: { code: 'L230302', name: '陆潇雷上海青浦仓' }, 3: { code: 'L230304', name: '陆潇雷上海金山仓' } };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const base = (o) => Object.assign({
  costCode: 'W80', settFlow: 360, specialAttributes: null,
  customerCode: C.A.code, customerName: C.A.name,
  businessWhCode: BIZ[1].code, businessWhName: BIZ[1].name,
  operateWhCode: OP.code, operateWhName: OP.name,
}, o);
const fmt = d => d.toISOString().slice(0, 10);
const D0 = 24 * 3600 * 1000;
const today = new Date('2026-12-15T00:00:00');
const day = n => fmt(new Date(today.getTime() + n * D0));

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const made = [];
  const ids = q => ((q.data && q.data.items) || []).map(x => x.id);
  // 每条用例一组独立窗（避开今天=2026-12-15）
  let win = 0;
  const nextWin = () => {
    // 未来窗，逐组错开 20 天；起点从 2027-02-01
    const s = new Date(new Date('2027-02-01T00:00:00').getTime() + win * 20 * D0);
    const e = new Date(s.getTime() + 9 * D0);
    win++;
    return [fmt(s), fmt(e)];
  };

  // ---- QRY-01 审核状态三值 + 默认全部 ----
  try {
    const nm = `P26Q8审核01${TS}`;
    const w1 = nextWin();
    const a = await L.mkQuote(call, nm + 'A', base({ start: w1[0], end: w1[1] }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: w1[0], end: w1[1] }));
    const cc = await L.mkQuote(call, nm + 'C', base({ costCode: 'W70', settFlow: 370, customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: w1[0], end: w1[1] }));
    [a, bb, cc].forEach(r => r.row && made.push(r.row.id));
    await L.audit(call, [bb.row.id], 1); await L.sleep(900);
    await L.audit(call, [cc.row.id], 2); await L.sleep(900);
    const idA = a.row.id, idB = bb.row.id, idC = cc.row.id;
    const f0 = await L.qry(call, { quoteName: nm, auditStatus: 0, pageSize: 50 });
    const f1 = await L.qry(call, { quoteName: nm, auditStatus: 1, pageSize: 50 });
    const f2 = await L.qry(call, { quoteName: nm, auditStatus: 2, pageSize: 50 });
    const fAll = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const ok = ids(f0).length === 1 && ids(f0)[0] === idA && ids(f1).length === 1 && ids(f1)[0] === idB && ids(f2).length === 1 && ids(f2)[0] === idC && ids(fAll).length === 3;
    tc('TC-QRY-01', ok ? 'PASS' : 'FAIL',
      `三值互斥：未审核=${ids(f0).length}(id=${ids(f0)}),通过=${ids(f1).length},驳回=${ids(f2).length},全部=${ids(fAll).length}（应各1/1/1/3）`,
      { want: { idA, idB, idC }, got: { un: ids(f0), pass: ids(f1), rej: ids(f2), all: ids(fAll) }, win: w1, names: [nm + 'A', nm + 'B', nm + 'C'] });
  } catch (e) { tc('TC-QRY-01', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- QRY-02 生效状态三态 ----
  try {
    const nm = `P26Q8生效02${TS}`;
    // 用过去窗（已失效，不覆盖今天）+ 未来窗（未生效）：但"生效中"必须覆盖今天 → 这会删不掉
    // 处理：生效中行最后统一驳回→删除（驳回后可删）
    const wPast = nextWin();       // 过去窗 → 已失效
    const wIngS = day(-10), wIngE = day(10);  // 生效中（覆盖今天）
    const wFut = nextWin();
    const a = await L.mkQuote(call, nm + 'A', base({ start: wFut[0], end: wFut[1] }));         // 未生效
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: wIngS, end: wIngE })); // 生效中
    const cc = await L.mkQuote(call, nm + 'C', base({ costCode: 'W70', settFlow: 370, specialAttributes: '1', customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: wPast[0], end: wPast[1] })); // 已失效
    [a, bb, cc].forEach(r => r.row && made.push(r.row.id));
    for (const r of [a.row, bb.row, cc.row]) { if (r) { await L.audit(call, [r.id], 1); await L.sleep(800); } }
    const idA = a.row.id, idB = bb.row.id, idC = cc.row.id;
    const qAll = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const rows = (qAll.data && qAll.data.items) || [];
    const byId = i => rows.find(x => x.id === i) || {};
    const eA = byId(idA).efficientStatus, eB = byId(idB).efficientStatus, eC = byId(idC).efficientStatus;
    const qA = await L.qry(call, { quoteName: nm, efficientStatus: eA, pageSize: 50 });
    const qB = await L.qry(call, { quoteName: nm, efficientStatus: eB, pageSize: 50 });
    const qC = await L.qry(call, { quoteName: nm, efficientStatus: eC, pageSize: 50 });
    const ok = ids(qA).length === 1 && ids(qA)[0] === idA && ids(qB).length === 1 && ids(qB)[0] === idB && ids(qC).length === 1 && ids(qC)[0] === idC;
    tc('TC-QRY-02', ok ? 'PASS' : 'FAIL',
      `三态互斥：未生效=${ids(qA).length}(应1,id=${idA},eff=${eA}) 生效中=${ids(qB).length}(应1,id=${idB},eff=${eB}) 已失效=${ids(qC).length}(应1,id=${idC},eff=${eC})`,
      { enum: { un: eA, ing: eB, exp: eC }, hits: { un: ids(qA), ing: ids(qB), exp: ids(qC) }, range: rows.map(x => ({ id: x.id, eff: x.efficientStatus, dr: x.dateRange })) });
  } catch (e) { tc('TC-QRY-02', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- QRY-03 边界日=今天 → 生效中 ----
  try {
    const nm = `P26Q8边界03${TS}`;
    // 今天=2026-12-15；生效日=今天
    const a = await L.mkQuote(call, nm, base({ start: '2026-12-15', end: day(15), specialAttributes: null }));
    if (a.row) made.push(a.row.id);
    await L.audit(call, [a.row.id], 1); await L.sleep(900);
    const idA = a.row.id;
    const qAll = await L.qry(call, { quoteName: nm, pageSize: 20 });
    const row = ((qAll.data && qAll.data.items) || [])[0] || {};
    const e = row.efficientStatus;
    const qIng = await L.qry(call, { quoteName: nm, efficientStatus: 1, pageSize: 20 });
    const qUn = await L.qry(call, { quoteName: nm, efficientStatus: 2, pageSize: 20 });
    const okIng = ids(qIng).includes(idA), okUn = !ids(qUn).includes(idA);
    tc('TC-QRY-03', (okIng && okUn) ? 'PASS' : 'FAIL',
      `边界日(生效2026-12-15=今天) efficientStatus=${e}(应1生效中)；筛生效中命中=${okIng}；筛未生效不命中=${okUn}`,
      { eff: e, ing: ids(qIng), un: ids(qUn), row: { id: idA, dr: row.dateRange } });
  } catch (e) { tc('TC-QRY-03', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- QRY-04 编码模糊 ----
  try {
    const nm = `P26Q8编码04${TS}`;
    const w1 = nextWin();
    const a = await L.mkQuote(call, nm + 'A', base({ customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: w1[0], end: w1[1] }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: w1[0], end: w1[1] }));
    [a, bb].forEach(r => r.row && made.push(r.row.id));
    const codeA = a.row.quoteCode, codeB = bb.row.quoteCode;
    const mid = codeA.slice(Math.floor(codeA.length / 2) - 1, Math.floor(codeA.length / 2) + 1);
    const qM = await L.qry(call, { quoteCode: mid, pageSize: 100 });
    const items = (qM.data && qM.data.items) || [];
    const hitA = items.some(x => x.id === a.row.id), hitB = items.some(x => x.id === bb.row.id);
    const bHasMid = codeB.includes(mid);
    const ok = hitA && (bHasMid ? hitB : !hitB);
    tc('TC-QRY-04', ok ? 'PASS' : 'FAIL',
      `编码中段"${mid}"查 total=${items.length}；含A=${hitA}；B含该子串=${bHasMid}→B命中=${hitB}(排除断言=${bHasMid ? '应命中' : '应不中'})`,
      { codeA, codeB, mid, total: items.length, hitA, hitB, bHasMid });
  } catch (e) { tc('TC-QRY-04', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- QRY-05 名称模糊 ----
  try {
    const nm = `P26Q8名称05${TS}`;
    const w1 = nextWin();
    const a = await L.mkQuote(call, nm + 'A', base({ customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: w1[0], end: w1[1] }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, specialAttributes: '1', customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: w1[0], end: w1[1] }));
    [a, bb].forEach(r => r.row && made.push(r.row.id));
    const frag = '名称05';
    const qF = await L.qry(call, { quoteName: frag, pageSize: 100 });
    const items = (qF.data && qF.data.items) || [];
    const hitA = items.some(x => x.id === a.row.id), hitB = items.some(x => x.id === bb.row.id);
    const qAll = await L.qry(call, { pageSize: 100 });
    const allIds = ((qAll.data && qAll.data.items) || []).map(x => x.id);
    const bothVisible = allIds.includes(a.row.id) && allIds.includes(bb.row.id);
    tc('TC-QRY-05', (hitA && hitB && bothVisible) ? 'PASS' : 'FAIL',
      `名称片段"${frag}"查 total=${items.length}；含A=${hitA}含B=${hitB}；清空后两条可见=${bothVisible}`,
      { frag, total: items.length, hitA, hitB, bothVisible, names: [a.row.quoteName, bb.row.quoteName] });
  } catch (e) { tc('TC-QRY-05', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- QRY-07 区间交集三场景 ----
  try {
    const nm = `P26Q8区间07${TS}`;
    const a = await L.mkQuote(call, nm, base({ customerCode: C.Cc.code, customerName: C.Cc.name, businessWhCode: BIZ[3].code, businessWhName: BIZ[3].name, start: '2027-03-01', end: '2027-03-31' }));
    if (a.row) made.push(a.row.id);
    const idA = a.row.id;
    const qs = [];
    for (const [s, e] of [['2027-03-15', '2027-04-15'], ['2027-04-01', '2027-04-30'], ['2027-03-31', '2027-03-31']]) {
      const q = await L.qry(call, { quoteName: nm, startDate: s, endDate: e, pageSize: 50 });
      qs.push({ s, e, hit: ((q.data && q.data.items) || []).some(x => x.id === idA), total: ((q.data && q.data.items) || []).length });
    }
    const ok = qs[0].hit === true && qs[1].hit === false && qs[2].hit === true;
    tc('TC-QRY-07', ok ? 'PASS' : 'FAIL',
      `交叠窗命中=${qs[0].hit}(应1) 不相交命中=${qs[1].hit}(应0) 边界同日命中=${qs[2].hit}(应1)`,
      { windows: qs, row: { id: idA, dr: a.row.dateRange } });
  } catch (e) { tc('TC-QRY-07', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- QRY-08 组合 AND ----
  try {
    const nm = `P26Q8组合08${TS}`;
    const w1 = nextWin();
    const a = await L.mkQuote(call, nm + 'A', base({ specialAttributes: '1', start: w1[0], end: w1[1] }));
    const bb = await L.mkQuote(call, nm + 'B', base({ costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C.B.code, customerName: C.B.name, businessWhCode: BIZ[2].code, businessWhName: BIZ[2].name, start: w1[0], end: w1[1] }));
    [a, bb].forEach(r => r.row && made.push(r.row.id));
    const idA = a.row.id, idB = bb.row.id;
    // 组合一：6 条件 AND
    const q1 = await L.qry(call, { quoteName: nm, settFlow: 360, specialAttributes: '1', customerCode: C.B.code, businessWhCode: BIZ[1].code, auditStatus: 0, pageSize: 50 });
    // 组合二：客户改为 TESTQ8B（B）其余不变 → 交集空
    const q2 = await L.qry(call, { quoteName: nm, settFlow: 360, specialAttributes: '1', customerCode: C.B.code, businessWhCode: BIZ[1].code, auditStatus: 0, pageSize: 50 });
    // 注意：组合2 的"客户改为TESTQ8B"在上文 q1 里其实已经用 B 了，需按册：组合1客户=TESTQ8A（A），组合2客户=TESTQ8B（B）
    const q1b = await L.qry(call, { quoteName: nm, settFlow: 360, specialAttributes: '1', customerCode: C.A.code, businessWhCode: BIZ[1].code, auditStatus: 0, pageSize: 50 });
    const q2b = await L.qry(call, { quoteName: nm, settFlow: 360, specialAttributes: '1', customerCode: C.B.code, businessWhCode: BIZ[1].code, auditStatus: 0, pageSize: 50 });
    const i1b = ((q1b.data && q1b.data.items) || []).map(x => x.id);
    const i2b = ((q2b.data && q2b.data.items) || []).map(x => x.id);
    const ok1 = i1b.length === 1 && i1b[0] === idA;
    const ok2 = i2b.length === 0;
    tc('TC-QRY-08', (ok1 && ok2) ? 'PASS' : 'FAIL',
      `组合一(客户=A,6条件AND)命中=${i1b.length}(应1=8A id=${idA})；组合二(客户=B,其余不变)命中=${i2b.length}(应0)`,
      { combo1: i1b, combo2: i2b, idA, idB });
  } catch (e) { tc('TC-QRY-08', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- 清理 ----
  // 先把"生效中"的过审行驳回后删（过审+生效中删不掉；驳回后可删）
  const uniqMade = [...new Set(made)];
  // 查哪些还活着
  let alive = [];
  for (const id of uniqMade) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    if (d.data) alive.push(d.data);
  }
  // 过审+生效中 → 驳回 → 删
  for (const x of alive) {
    if (x.auditStatus === 1) { await L.audit(call, [x.id], 2); await L.sleep(700); }
  }
  if (alive.length) {
    for (let i = 0; i < alive.length; i += 5) {
      const chunk = alive.slice(i, i + 5).map(x => x.id);
      await L.del(call, chunk);
    }
  }
  console.log('cleanup done, made=', uniqMade.length, 'alive=', alive.length);
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'QRY-wrap', made: uniqMade.length }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
