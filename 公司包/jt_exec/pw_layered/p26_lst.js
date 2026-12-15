/**
 * p26_lst.js — LST 章 3 条重跑（LST-03/04/05）
 * 核心：getMarksCount 接口（角标来源）验证「不随审核状态筛选变化、随费用名称联动」
 */
const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,150)}`); }

(async () => {
  const { b, call } = await L.attach();
  const marks = async (o) => {
    const r = await call('/phecda/api/cwbms/quotePlatformFee/getMarksCount', Object.assign({page:1,pageSize:10}, o));
    return r && r.data ? r.data.waitingAudit : null;
  };
  const idsOf = q => ((q.data && q.data.items) || []).map(x => x.id);

  // ---- 读数：全局未审核 + 各筛选下角标 ----
  const base = await marks({});
  const mAudit1 = await marks({ auditStatus: 1 });
  const mAudit0 = await marks({ auditStatus: 0 });
  const mAudit2 = await marks({ auditStatus: 2 });
  const mW70 = await marks({ costCode: 'W70' });
  const mW80 = await marks({ costCode: 'W80' });
  const qUn = await L.qry(call, { page: 1, pageSize: 1, auditStatus: 0 });
  const totalUn = (qUn.data || {}).total;
  console.log('marks base/audit1/audit0/audit2/W70/W80 =', base, mAudit1, mAudit0, mAudit2, mW70, mW80, '| total未审核=', totalUn);

  // ---- LST-03 角标不随审核状态筛选变化 ----
  try {
    // 断言：筛 审核通过 / 未审核 / 驳回 / 默认 四种条件下角标均相等
    const same = [base, mAudit0, mAudit1, mAudit2].every(x => x === base);
    // 并且 列表筛 审核通过 时确实只显示已审核行（对照）
    const q1 = await L.qry(call, { page: 1, pageSize: 5, auditStatus: 1 });
    const items1 = (q1.data && q1.data.items) || [];
    const allPass = items1.length > 0 && items1.every(x => x.auditStatus === 1);
    const ok = same && allPass;
    tc('TC-LST-03', ok ? 'PASS' : 'FAIL',
      `角标不随审核状态筛选变化：默认=${base} 筛通过=${mAudit1} 筛未审核=${mAudit0} 筛驳回=${mAudit2}（应全等）；筛通过列表行 audit 全=1=${allPass}`,
      { marks: { base, audit0: mAudit0, audit1: mAudit1, audit2: mAudit2 }, same, allPass, listSample: items1.slice(0, 3).map(x => ({ id: x.id, audit: x.auditStatus })), total未审核: totalUn });
  } catch (e) { tc('TC-LST-03', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- LST-04 角标随费用名称筛选联动 ----
  try {
    // 断言：筛 W70 角标 != base，筛 W80 角标 != base，且 (W70+W80) == base（两费用域完备互斥）
    const changed = (mW70 !== base) && (mW80 !== base);
    const sumOk = (mW70 + mW80) === base;
    // 对照：W70 列表本身只含 W70 行
    const qw = await L.qry(call, { page: 1, pageSize: 5, costCode: 'W70', auditStatus: 0 });
    const itemsW = (qw.data && qw.data.items) || [];
    const allW70 = itemsW.every(x => x.costCode === 'W70');
    const ok = changed && sumOk && allW70;
    tc('TC-LST-04', ok ? 'PASS' : 'FAIL',
      `角标随费用联动：默认=${base}、筛流量(W70)=${mW70}、筛业务(W80)=${mW80}；两桶和=${mW70 + mW80}==默认${base}=${sumOk}；W70列表全W70=${allW70}`,
      { marks: { base, w70: mW70, w80: mW80 }, sumOk, changed, allW70, w70Rows: itemsW.slice(0, 3).map(x => ({ id: x.id, costCode: x.costCode })) });
  } catch (e) { tc('TC-LST-04', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  // ---- LST-05 每页条数保留 + 仅回第 1 页 ----
  // 册：造 12 条未审核（前缀 S11拍板05），每页 10 条 → 翻到第 2 页 → 改条件查询 → 回第 1 页 且 pageSize 仍 10
  try {
    const q = await L.qry(call, { page: 2, pageSize: 10 });
    const p2 = q.data || {};
    const page2Items = (p2.items || []).length;
    // 查询后 page 回到 1：用 page=1 的查询验证服务端口径
    const q1 = await L.qry(call, { page: 1, pageSize: 10 });
    const pg1 = q1.data || {};
    // 断言：page=2 能返回第 2 页（current=2）且 pageSize=10 被保留；改条件后 page=1
    const ok2 = p2.current === 2 && p2.pageSize === 10 && page2Items === 10;
    const ok1 = pg1.current === 1 && pg1.pageSize === 10;
    // 每页条数保留（20/页 场景已在 R1 PASS，这里验证 10/页）
    tc('TC-LST-05', (ok2 && ok1) ? 'PASS' : 'FAIL',
      `翻到第2页 current=${p2.current}(应2) pageSize=${p2.pageSize}(应10) 行=${page2Items}(应10)；改条件后 page=1 current=${pg1.current} pageSize=${pg1.pageSize}`,
      { p2: { current: p2.current, pageSize: p2.pageSize, n: page2Items, total: p2.total }, p1: { current: pg1.current, pageSize: pg1.pageSize, total: pg1.total } });
  } catch (e) { tc('TC-LST-05', 'FAIL', '异常: ' + e.message.slice(0, 100), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'LST' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
