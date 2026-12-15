/**
 * p26_dup.js — DUP 章 2 条重跑（DUP-01 七维同键拦截 / DUP-09 已审核仍参与比对）
 * 册定客户/仓 → 系统真实值等价替换（契约自测客户172 + 成都直营仓 + 西安直营仓）
 */
const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,150)}`); }

const A = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const BIZ = { code: 'ZTOCD001', name: '成都直营仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);

  // ================= DUP-01 七维键全同 + 区间重叠 → 拦截 =================
  try {
    const nm = `P26判重基准D3${TS}`;
    // 基准：W80/360/贴单(1)/客户A/仓1/操作仓/2027-03-05~2027-03-31/明细 0~100.5 单价12.3456
    const base = await L.mkQuote(call, nm, {
      costCode: 'W80', settFlow: 360, specialAttributes: '1',
      customerCode: A.code, customerName: A.name,
      businessWhCode: BIZ.code, businessWhName: BIZ.name,
      operateWhCode: OP.code, operateWhName: OP.name,
      start: '2027-03-05', end: '2027-03-31',
      detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
      remark: 'P26DUP01',
    });
    console.log('基准造数:', base.row ? base.row.id + ' ' + base.row.quoteCode : JSON.stringify(base.resp).slice(0, 200));
    if (!base.row) throw new Error('基准造数失败');
    // 尝试：同七维 + 区间落入（2027-03-10~03-20）+ 明细不同（0~88.5 单价13.5）
    const tryR = await L.mkQuote(call, `P26判重尝试D3${TS}`, {
      costCode: 'W80', settFlow: 360, specialAttributes: '1',
      customerCode: A.code, customerName: A.name,
      businessWhCode: BIZ.code, businessWhName: BIZ.name,
      operateWhCode: OP.code, operateWhName: OP.name,
      start: '2027-03-10', end: '2027-03-20',
      detail: [{ unitPrice: 13.5, beginValue: 0, endValue: 88.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
      remark: 'P26DUP01尝试',
    });
    const blocked = tryR.resp && (tryR.resp.statusCode === 'DEF001' || /重复/.test(tryR.resp.message || ''));
    const msg = tryR.resp ? (tryR.resp.message || '') : '';
    // 列表不新增：查该名称
    const q = await L.qry(call, { quoteName: `P26判重尝试D3${TS}`, pageSize: 10 });
    const added = ((q.data && q.data.items) || []).length;
    const ok = blocked && added === 0;
    tc('TC-DUP-01', ok ? 'PASS' : 'FAIL',
      `七维同键+区间落入→拦截=${blocked}；提示="${msg.slice(0, 40)}"；列表新增=${added}(应0)`,
      { baseId: base.row.id, baseCode: base.row.quoteCode, tryResp: tryR.resp, msg, added });
    // 清理基准（未审核可删）
    if (base.row) await L.del(call, [base.row.id]);
  } catch (e) { tc('TC-DUP-01', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // ================= DUP-09 已审核基准仍参与判重 =================
  try {
    const nm = `P26判重全态D3${TS}`;
    // 基准：W80/360/特空/客户空/业务仓空/操作仓=西安/2027-03-05~03-31 → 审核通过
    const base = await L.mkQuote(call, nm, {
      costCode: 'W80', settFlow: 360, specialAttributes: null,
      customerCode: null, businessWhCode: null,
      operateWhCode: OP.code, operateWhName: OP.name,
      start: '2027-03-05', end: '2027-03-31',
      detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
      remark: 'P26DUP09',
    });
    console.log('基准造数:', base.row ? base.row.id + ' ' + base.row.quoteCode : JSON.stringify(base.resp).slice(0, 200));
    if (!base.row) throw new Error('基准造数失败(可能撞历史兜底行)');
    // 过审
    const ar = await L.audit(call, [base.row.id], 1);
    console.log('过审:', JSON.stringify(ar).slice(0, 100));
    await L.sleep(1000);
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: base.row.id });
    console.log('审核后 audit:', d.data && d.data.auditStatus);
    // 尝试同六维 + 区间落入 → 应拦
    const tryR = await L.mkQuote(call, `P26判重全态尝试D3${TS}`, {
      costCode: 'W80', settFlow: 360, specialAttributes: null,
      customerCode: null, businessWhCode: null,
      operateWhCode: OP.code, operateWhName: OP.name,
      start: '2027-03-10', end: '2027-03-20',
      detail: [{ unitPrice: 13.5, beginValue: 0, endValue: 88.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
      remark: 'P26DUP09尝试',
    });
    const blocked = tryR.resp && (tryR.resp.statusCode === 'DEF001' || /重复/.test(tryR.resp.message || ''));
    const msg = tryR.resp ? (tryR.resp.message || '') : '';
    const ok = blocked && d.data && d.data.auditStatus === 1;
    tc('TC-DUP-09', ok ? 'PASS' : 'FAIL',
      `基准已审核(auditStatus=${d.data && d.data.auditStatus})+同六维区间落入→拦截=${blocked}；提示="${msg.slice(0, 40)}"`,
      { baseId: base.row.id, baseCode: base.row.quoteCode, audit: d.data && d.data.auditStatus, tryResp: tryR.resp, msg });
  } catch (e) { tc('TC-DUP-09', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'DUP' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
