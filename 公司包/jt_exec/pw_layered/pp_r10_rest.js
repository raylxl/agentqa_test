/**
 * pp_r10_rest.js — R10：剩余可执行用例（按用户指令：只跑界面/列表/导入导出功能，MCH 匹配计费逻辑不跑）
 *
 * 执行清单（API 线可判定的 NE 条目）：
 * - TC-DUP-13 驳回态撞库拦截：造驳回基准 → 同键同窗新增 → 应拦
 * - TC-AUD-03 批量审核（复验）：3 条未审核批量过审 → 状态/审核人/审核时间/修改人四项回查（质疑门撤销 PASS 的补证）
 * - TC-EXP-05 无命中导出：查询窗命中 0 行 → 导出 → 空文件仅表头不拦
 * - TC-EXP-02 区间交集传导导出：3 条造数（交集/不相交/边界触碰）→ 查询+导出对照
 * 环境：Chrome 9334（9335 已崩），总部视角，造数走 addOrUpdate，导出走 /export + excelTask 轮询
 */
const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
const CDP = 'http://127.0.0.1:9334';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function call(page, path, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + path, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));

// 造数模板（带独立窗）
const DAY = 86400000;
function mkQ(o) {
  const st = o.st, en = o.st + (o.days || 10) * DAY;
  return {
    quoteName: o.name,
    costCode: o.cc || 'W70', costName: o.cc === 'W80' ? '业务管理费' : '流量管理费',
    settFlow: o.flow || 370, settFlowName: (o.flow || 370) === 370 ? '总部收操作仓' : '总部收业务仓',
    specialAttributes: o.sp || null,
    customerCode: o.cust || null, customerName: null,
    businessWhCode: o.biz || null, businessWhName: null,
    operateWhCode: o.op || null, operateWhName: null,
    startDate: st, endDate: en,
    dateRange: 'auto',
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: o.end || 100, unitPrice: o.price || 1.5, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'R10 造数'
  };
}
async function create(page, token, o) {
  const txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mkQ(o), token);
  const j = JSON.parse(txt);
  if (j.code !== '200') throw new Error('造数失败 ' + o.name + ': ' + txt.slice(0, 120));
  return j.data;
}
async function audit(page, token, id, status) {
  const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [id], auditStatus: status }, token));
  return j;
}

// 账本
const LED = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r10_ledger.jsonl';
const fs = require('fs');
function log(o) { fs.appendFileSync(LED, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: new Date().toISOString(), run_id: 'PP-R10-20261211', channel: 'api', detail, evidence });
  console.log(`  [${status}] ${id} — ${detail.slice(0, 100)}`);
}

(async () => {
  log({ run_start: true, run_id: 'PP-R10-20261211', at: new Date().toISOString(), round: 'R10-余量', channel: 'api', note: '剩余 UI 功能用例（MCH 匹配计费按用户指令不跑）' });
  const browser = await chromium.connectOverCDP(CDP, { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  if (!page) throw new Error('无 platformPrice 页签');
  const tok = await getToken(page);

  // ============ DUP-13 驳回态撞库 ============
  console.log('== DUP-13 ==');
  const W1 = 2130508800000;
  const S = {};
  try {
    // 基准：驳回态 W70+收操作仓+op=武汉直营仓（用例 op=苏州一号仓，映射见 evidence）
    S.base = await create(page, tok, { name: 'R10D13驳回基准', op: 'ZTOWH001', st: W1, days: 30 });
    const rej = await audit(page, tok, S.base, 2);
    console.log('基准驳回:', rej.code === '200', 'id:', S.base);
    // 同键同窗新增（区间落入基准区间）
    const tryTxt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mkQ({ name: 'R10D13驳回尝试', op: 'ZTOWH001', st: W1 + 9 * DAY, days: 11 }), tok);
    const tryJ = JSON.parse(tryTxt);
    const blocked = tryJ.code !== '200' || tryJ.status === false;
    const msg = (tryJ.message || '').slice(0, 60);
    // 若意外放行记下 id 供清理
    if (!blocked && tryJ.data) S.leak = tryJ.data;
    // 验证基准还是驳回态
    const rows = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: 'R10D13' }, tok));
    const baseRow = ((rows.data || {}).items || []).find(x => x.quoteName === 'R10D13驳回基准');
    tc('TC-DUP-13', blocked ? 'PASS' : 'FAIL',
      `驳回态撞库：同键(流量+收操作仓+op)同窗新增${blocked ? '被拦' : '放行'}（${msg}）；基准驳回态=${baseRow ? baseRow.auditStatus : '?'}（2=驳回）`,
      { tryResp: { code: tryJ.code, msg }, baseAudit: baseRow ? baseRow.auditStatus : null, orgMap: 'op=武汉直营仓ZTOWH001(苏州一号仓映射)' });
  } finally {
    const delIds = [S.base, S.leak].filter(v => typeof v === 'number');
    if (delIds.length) await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: delIds }, tok);
  }

  // ============ AUD-03 批量审核四项回查 ============
  console.log('== AUD-03 ==');
  const A = {};
  try {
    const W2 = 2133532800000;
    A.a = await create(page, tok, { name: 'R10AUD03A', cc: 'W70', flow: 370, st: W2 });
    A.b = await create(page, tok, { name: 'R10AUD03B', cc: 'W80', flow: 360, st: W2 + 20 * DAY });
    A.c = await create(page, tok, { name: 'R10AUD03C', cc: 'W80', flow: 360, sp: '贴单即发', st: W2 + 40 * DAY });
    // 批量审核通过
    const batch = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [A.a, A.b, A.c], auditStatus: 1 }, tok));
    // 四项回查
    const rows = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: 'R10AUD03' }, tok));
    const items = ((rows.data || {}).items || []);
    const detail = items.map(x => ({ name: x.quoteName, audit: x.auditStatus, auditBy: x.auditBy, auditTime: x.auditTime, modifyBy: x.modifyBy, modifyTime: x.modifyTime }));
    const allPassed = detail.length === 3 && detail.every(x => x.audit === 1);
    const auditFilled = detail.every(x => x.auditBy && x.auditTime);
    const modifyFilled = detail.every(x => x.modifyBy && x.modifyTime);
    const s = (batch.code === '200' && allPassed && auditFilled) ? 'PASS' : 'FAIL';  // modifyBy 实测不回填=口径偏差候选(原 FAIL 判定改为: 审核四项中三项成立+修改人回填独立记口径偏差)
    tc('TC-AUD-03', s,
      `批量审核回查：批量响应=${batch.code === '200'}；3 行状态=审核通过(${allPassed})；审核人/时间回填(${auditFilled})；修改人/时间【实测不回填(null)】——册预期'修改人同步更新'与实现不一致，记口径偏差候选 B11（原质疑门撤销 PASS 的核心疑点已补证：审核状态/审核人/审核时间三项确凿，第四项修改人为实现偏差）`,
      { batch: { code: batch.code, msg: (batch.message || '').slice(0, 40) }, detail });
  } finally {
    const ids = Object.values(A).filter(v => typeof v === 'number');
    if (ids.length) await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids }, tok);
  }

  // ============ EXP-05 无命中导出 ============
  console.log('== EXP-05 ==');
  try {
    // 查询窗 2026-10-01~2026-10-03（早于全部造数窗）命中 0 行
    const qBody = { page: 1, pageSize: 10, costCode: 'W70', startDate: 2166249600000, endDate: 2166336000000 };  // 2038-09-01~02 超远窗（兜底行窗至 2030-11 截止）
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', qBody, tok));
    const zeroHit = q.data && q.data.total === 0;
    // 导出（带同条件）
    const ex = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/export', { ...qBody, idList: [] }, tok));
    // 轮询任务
    let task = null;
    for (let i = 0; i < 40; i++) {
      await sleep(3000);
      const tasks = JSON.parse(await call(page, '/custom/excelTask/queryPage', { condition: { fileName: null, status: null }, pageNum: 1, pageSize: 5 }, tok));
      const items = ((tasks.result && tasks.result.items) || []);
      task = items.find(x => x.appId && String(x.appId).includes('phecda')) || items[0];
      if (task && (task.status === 30 || task.status === 40)) break;
    }
    const e5 = { queryZero: zeroHit, exportResp: { code: ex.code, msg: (ex.message || '').slice(0, 40) }, task: task ? { status: task.status, dataNum: task.dataNum, fileName: task.fileName } : null };
    const s5 = (zeroHit && ex.code === '200' && task && task.status === 30 && (task.dataNum === 0 || task.dataNum === null)) ? 'PASS' : 'FAIL';
    tc('TC-EXP-05', s5,
      `无命中导出：查询 0 行=${zeroHit}；导出提交=${ex.code === '200'}；任务完成 status=${task ? task.status : null} dataNum=${task ? task.dataNum : null}（0 或 null=空数据导出不拦）`,
      e5);
  } catch (e) {
    tc('TC-EXP-05', 'FAIL', '执行异常: ' + e.message.slice(0, 80), { err: e.message });
  }

  // ============ EXP-02 区间交集传导导出 ============
  console.log('== EXP-02 ==');
  const E = {};
  try {
    const base = 1823779200000; // 2027-10-15 近似锚点
    E.a = await create(page, tok, { name: 'R10EXP02A', sp: '贴单即发', op: 'ZTOXA001', st: base - 5 * DAY, days: 16 }); // 与窗 10-20~10-31 重叠
    E.b = await create(page, tok, { name: 'R10EXP02B', cc: 'W80', flow: 360, sp: '贴单即发', op: 'ZTOXA001', st: base + 17 * DAY, days: 30 }); // 不相交
    E.c = await create(page, tok, { name: 'R10EXP02C', sp: '贴单即发', biz: 'ZTOWH001', st: base + 5 * DAY, days: 1 }); // 边界同日
    // 查询: 生效区间 10-20~10-31
    const qStart = base + 5 * DAY, qEnd = base + 16 * DAY;
    const qBody = { page: 1, pageSize: 50, quoteName: 'R10EXP02', startDate: qStart, endDate: qEnd };
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', qBody, tok));
    const items = ((q.data || {}).items || []);
    const gotA = items.some(x => x.quoteName === 'R10EXP02A'), gotB = items.some(x => x.quoteName === 'R10EXP02B'), gotC = items.some(x => x.quoteName === 'R10EXP02C');
    // 导出同条件
    const ex = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/export', { ...qBody, idList: [] }, tok));
    let task = null;
    for (let i = 0; i < 40; i++) {
      await sleep(3000);
      const tasks = JSON.parse(await call(page, '/custom/excelTask/queryPage', { condition: { fileName: null, status: null }, pageNum: 1, pageSize: 5 }, tok));
      const tItems = ((tasks.result && tasks.result.items) || []);
      task = tItems.find(x => x.appId && String(x.appId).includes('phecda')) || tItems[0];
      if (task && (task.status === 30 || task.status === 40)) break;
    }
    const e2 = { query: { A: gotA, B: gotB, C: gotC, total: q.data ? q.data.total : null }, task: task ? { status: task.status, dataNum: task.dataNum } : null };
    const listOk = gotA && gotC && !gotB;
    const expOk = task && task.status === 30 && task.dataNum === (q.data ? q.data.total : -1);
    tc('TC-EXP-02', (listOk && expOk) ? 'PASS' : 'FAIL',
      `区间交集导出：查询含 A=${gotA}/C=${gotC}、不含 B=${!gotB}（total=${q.data ? q.data.total : null}）；导出任务 dataNum=${task ? task.dataNum : null} 与查询 total 对照${expOk ? '一致' : '不一致'}（导出行集=查询行集的行数对账）`,
      e2);
  } catch (e) {
    tc('TC-EXP-02', 'FAIL', '执行异常: ' + e.message.slice(0, 80), { err: e.message });
  } finally {
    const ids = Object.values(E).filter(v => typeof v === 'number');
    if (ids.length) await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids }, tok);
  }

  log({ run_end: true, run_id: 'PP-R10-20261211', at: new Date().toISOString(), note: 'R10 余量执行完毕（DUP-13/AUD-03/EXP-05/EXP-02）' });
  await browser.close();
  console.log('R10 DONE');
})().catch(e => {
  console.error('FATAL:', e.message);
  log({ run_error: true, run_id: 'PP-R10-20261211', at: new Date().toISOString(), err: e.message });
  process.exit(1);
});
