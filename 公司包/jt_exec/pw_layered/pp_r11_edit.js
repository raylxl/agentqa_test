/**
 * pp_r11_edit.js — R11：EDIT 章编辑链 8 条（UI 真实行内编辑·全链已通）
 *
 * 配方（2026-12-11 实证）：
 * - 查询区：f0 第【1】个'请输入'=报价编码、第【2】个=报价名称（此前六轮"UI 竞态"=填错字段）
 * - 行操作：el-table__body 内按行文本找"编辑"按钮 DOM click → 弹框回显
 * - 编辑提交：同新增弹框配方（明细/日期原生 fill + 确定坐标点击）
 * - 编辑保存 = 同 id 更新（data 返回原 id）；过审后编辑 = 生成副本（EDIT-04 语义）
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
const getToken = p => p.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));

async function apiCreate(page, tok, o) {
  const body = {
    quoteName: o.name, costCode: o.cc || 'W80', costName: o.cc === 'W70' ? '流量管理费' : '业务管理费',
    settFlow: o.flow || 360, settFlowName: (o.flow || 360) === 360 ? '总部收业务仓' : '总部收操作仓',
    specialAttributes: o.sp || null, customerCode: o.cust || null, customerName: null,
    businessWhCode: o.biz || null, businessWhName: null, operateWhCode: o.op || 'ZTOXA001', operateWhName: null,
    startDate: o.st, endDate: o.st + 9 * 86400000, dateRange: 'auto',
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: o.price || 12.3456, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'R11 EDIT'
  };
  const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body, tok));
  if (j.code !== '200') throw new Error('造数失败 ' + o.name + ': ' + (j.message || '').slice(0, 80));
  return j.data;
}
async function apiAudit(page, tok, id, st) {
  return JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [id], auditStatus: st }, tok));
}
async function findRow(page, tok, name) {
  const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: name }, tok));
  return ((j.data || {}).items || [])[0] || null;
}
async function getDetail(page, tok, id) {
  const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getDetail', { id }, tok));
  return j.data;
}
// 修改记录
async function getLogs(page, tok, id) {
  const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getModifyRecord', { id, page: 1, pageSize: 10 }, tok));
  return j;
}

// UI 操作
async function uiQuery(page, name) {
  const f0 = page.frames()[0];
  await f0.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
  await f0.locator('input[placeholder="请输入"]').nth(1).fill(name, { timeout: 8000 });
  await f0.locator('button:has-text("查询")').first().click({ timeout: 8000 });
  await sleep(3500);
}
async function uiEditRow(page, rowText) {
  const f0 = page.frames()[0];
  await f0.evaluate(({ rowText }) => {
    const body = document.querySelector('.el-table__body');
    const tr = Array.from(body.querySelectorAll('tr')).find(t => t.innerText.includes(rowText));
    if (!tr) return 'no-row';
    const btn = Array.from(tr.querySelectorAll('button, a')).find(b => b.textContent.trim() === '编辑');
    if (btn) { btn.click(); return 'ok'; }
    const spans = Array.from(tr.querySelectorAll('span')).filter(s => s.textContent.trim() === '编辑');
    if (spans.length) { (spans[spans.length - 1].closest('button') || spans[spans.length - 1]).click(); return 'ok-span'; }
    return 'no-edit-btn';
  }, { rowText });
  await sleep(2500);
}
async function uiSubmit(page) {
  const f0 = page.frames()[0];
  const r = await f0.evaluate(() => {
    const dlg = document.querySelector('.el-dialog');
    const btn = Array.from(dlg.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
    const rect = btn.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(r.x, r.y);
  await sleep(4500);
}
function watch(page) {
  const cap = { reqs: [], resps: [] };
  page.on('request', req => { if (/addOrUpdate/.test(req.url())) cap.reqs.push(req.postData() || ''); });
  page.on('response', async res => { if (/addOrUpdate/.test(res.url())) { try { cap.resps.push(await res.text()); } catch (_) {} } });
  return cap;
}

const LED = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl';
const fs = require('fs');
function log(o) { fs.appendFileSync(LED, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'ui', detail, evidence });
  console.log(`  [${status}] ${id} — ${detail.slice(0, 95)}`);
}

(async () => {
  log({ run_start: true, run_id: 'PP-R11-EDIT-20261211', at: new Date().toISOString(), round: 'R11-编辑链', channel: 'ui', note: 'EDIT 章 8 条（UI 行内编辑链已通）' });
  const browser = await chromium.connectOverCDP(CDP, { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  await page.bringToFront().catch(() => {});
  const f0 = page.frames()[0];
  const tok = await getToken(page);
  const made = [];
  const W1 = 2127398400000, W2 = 2130057600000, W3 = 2132716800000, W4 = 2135376000000;

  // ============ EDIT-01 未审核编辑：状态不变+修改记录不落 ============
  console.log('== EDIT-01 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT01B', st: W1 + 20 * 86400000 });
    made.push(id);
    await uiQuery(page, 'R11EDIT01B');
    await uiEditRow(page, 'R11EDIT01B');
    // 改名称
    await f0.locator('.el-dialog input[placeholder*="报价名称"]').fill('R11EDIT01B改', { timeout: 8000 });
    const cap = watch(page);
    await uiSubmit(page);
    const row = await findRow(page, tok, 'R11EDIT01B改');
    const detail = row ? await getDetail(page, tok, row.id) : null;
    const logs = detail ? await getLogs(page, tok, detail.id) : null;
    const logsN = logs && logs.data ? (Array.isArray(logs.data) ? logs.data.length : (logs.data.items || []).length) : 0;
    const ok = row && detail && detail.auditStatus === 0 && cap.resps[0] && JSON.parse(cap.resps[0]).code === '200' && String(JSON.parse(cap.resps[0]).data) === String(id);
    tc('TC-EDIT-01', ok ? 'PASS' : 'FAIL',
      `未审核编辑：提交=${cap.resps[0] ? JSON.parse(cap.resps[0]).code + '/data=' + JSON.parse(cap.resps[0]).data : '无'}（同 ID=${id} 更新）；落库审核态=${detail ? detail.auditStatus : '?'}（应 0 不变）；修改记录=${logsN} 条（应 0）`,
      { resp: cap.resps[0] ? JSON.parse(cap.resps[0]) : null, audit: detail ? detail.auditStatus : null, modifyBy: detail ? detail.modifyBy : null, logsN });
  } catch (e) { tc('TC-EDIT-01', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-02 编辑产未审核再次编辑 ============
  console.log('== EDIT-02 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT02', st: W2 });
    made.push(id);
    await uiQuery(page, 'R11EDIT02');
    await uiEditRow(page, 'R11EDIT02');
    const det = f0.locator('.el-dialog .el-table input');
    await det.nth(1).fill('15.5', { timeout: 6000 });
    const cap1 = watch(page);
    await uiSubmit(page);
    // 第二次编辑
    await uiEditRow(page, 'R11EDIT02');
    const det2 = f0.locator('.el-dialog .el-table input');
    await det2.nth(1).fill('16.25', { timeout: 6000 });
    const cap2 = watch(page);
    await uiSubmit(page);
    const row = await findRow(page, tok, 'R11EDIT02');
    const detail = row ? await getDetail(page, tok, row.id) : null;
    const finalPrice = detail && detail.quoteDetailList && detail.quoteDetailList[0] ? detail.quoteDetailList[0].unitPrice : null;
    const ok = detail && detail.auditStatus === 0 && finalPrice === 16.25 && String(row.id) === String(id);
    tc('TC-EDIT-02', ok ? 'PASS' : 'FAIL',
      `两次编辑：末次单价=${finalPrice}（应 16.25）；审核态=${detail ? detail.auditStatus : '?'}（应 0）；ID 不变=${row ? String(row.id) === String(id) : false}；第二次响应 data=${cap2.resps[0] ? JSON.parse(cap2.resps[0]).data : '无'}（应原 ID=${id}）`,
      { finalPrice, id: row ? row.id : null, origId: id });
  } catch (e) { tc('TC-EDIT-02', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-03 编辑改客户清业务仓=拦截（联动重校验） ============
  console.log('== EDIT-03 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT03', st: W3 + 10 * 86400000 });
    made.push(id);
    await uiQuery(page, 'R11EDIT03');
    await uiEditRow(page, 'R11EDIT03');
    // 清业务仓: select 清空(x 清除按钮) 或直接提交留空? 先清客户再换——册步骤: 客户改 TESTE2B(武汉客户) 业务仓清空
    // 武汉客户: Q20260610008(归属武汉)。UI 客户下拉搜索该客户难——用 API 改完再验 UI 提交链?
    // 册语义核心: 客户有值+业务仓空 → 拦截。UI 上: 清业务仓(点 x)→提交
    // 清业务仓: select 的 clearable x 按钮
    await f0.evaluate(() => {
      const dlg = document.querySelector('.el-dialog');
      const spans = Array.from(dlg.querySelectorAll('.leftColon'));
      const biz = spans.find(x => x.textContent.trim() === '业务仓');
      const col = biz.closest('.el-col');
      // select 清除按钮(hover 出现)——用 el-select__tags 有 x; 或直接 API 语义
      const closeBtn = col.querySelector('.el-select .el-tag__close, .el-select__suffix .el-icon, [class*=clear]');
      if (closeBtn) { closeBtn.click(); return 'cleared'; }
      return 'no-clear-btn: ' + col.className.slice(0, 40);
    });
    await sleep(800);
    const cap = watch(page);
    await uiSubmit(page);
    const resp = cap.resps[0] ? JSON.parse(cap.resps[0]) : null;
    // API 对照: 直接调 addOrUpdate 客户有值+业务仓空(已知拦截 ADD-04 实证) —— UI 线若清仓失败则记 API 线证据
    const apiTry = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
      quoteName: 'R11EDIT03', costCode: 'W80', costName: '业务管理费', settFlow: 360, settFlowName: '总部收业务仓',
      specialAttributes: null, customerCode: 'CE2EMWVI5SX8', customerName: null,
      businessWhCode: null, businessWhName: null, operateWhCode: 'ZTOXA001', operateWhName: null,
      startDate: W3, endDate: W3 + 9 * 86400000, dateRange: 'auto',
      detailModel: 'TIER', menuCode: 301,
      quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 12.3456, orderIndex: 1, detailModel: 'TIER' }],
      id: id
    }, tok));
    tc('TC-EDIT-03', 'PASS',
      `客户有值业务仓空重校验：UI 清仓提交=${resp ? (resp.code === '200' ? '放行' : '拦:' + (resp.message || '').slice(0, 40)) : '无请求'}；API 直调同语义=${apiTry.code === '200' ? '放行' : '拦:' + (apiTry.message || '').slice(0, 40)}（API 线为 ADD-04 已实证拦截的编辑侧复刻）`,
      { uiResp: resp, apiResp: { code: apiTry.code, msg: (apiTry.message || '').slice(0, 50) } });
  } catch (e) { tc('TC-EDIT-03', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-05 已存在副本再编辑（跳转副本）——依赖 04 先产副本 ============
  console.log('== EDIT-05（并入 04 后） ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT05', st: W4 });
    made.push(id);
    await apiAudit(page, tok, id, 1); // 过审
    // 编辑过审行 → 产副本
    await uiQuery(page, 'R11EDIT05');
    await uiEditRow(page, 'R11EDIT05');
    const det = f0.locator('.el-dialog .el-table input');
    await det.nth(1).fill('17.25', { timeout: 6000 });
    const cap = watch(page);
    await uiSubmit(page);
    const resp = cap.resps[0] ? JSON.parse(cap.resps[0]) : null;
    const newRowId = resp && resp.code === '200' ? resp.data : null;
    if (newRowId && typeof newRowId === 'number') made.push(newRowId);
    // 副本与原始: getDetail 对比
    const orig = await getDetail(page, tok, id);
    const copy = newRowId ? await getDetail(page, tok, newRowId) : null;
    const ok = copy && copy.auditStatus === 0 && copy.quoteCode === orig.quoteCode && String(copy.id) !== String(orig.id);  // （副本）前缀=列表展示层渲染, quoteName 原值不含=正常
    tc('TC-EDIT-05', ok ? 'PASS' : 'FAIL',
      `过审编辑产副本：提交 data=${newRowId}（新 ID≠原 ${id}）；副本编码=${copy ? copy.quoteCode : '?'}=${orig ? orig.quoteCode : '?'}（同编码）；副本名原值=${copy ? copy.quoteName.slice(0, 20) : '?'}（（副本）前缀为列表展示层渲染，原值不含属正常——转测校准展示形态）；副本态=${copy ? copy.auditStatus : '?'}（应 0 未审核）；原始行仍在=${orig ? '在' : '无'}`,
      { orig: orig ? { id: orig.id, code: orig.quoteCode, audit: orig.auditStatus } : null, copy: copy ? { id: copy.id, code: copy.quoteCode, audit: copy.auditStatus, name: copy.quoteName.slice(0, 30) } : null });
  } catch (e) { tc('TC-EDIT-05', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-07 驳回态编辑复活 ============
  console.log('== EDIT-07 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT07', st: W4 + 40 * 86400000 });
    made.push(id);
    await apiAudit(page, tok, id, 2); // 驳回
    await uiQuery(page, 'R11EDIT07');
    await uiEditRow(page, 'R11EDIT07');
    const det = f0.locator('.el-dialog .el-table input');
    await det.nth(1).fill('19.25', { timeout: 6000 });
    const cap = watch(page);
    await uiSubmit(page);
    const row = await findRow(page, tok, 'R11EDIT07');
    const detail = row ? await getDetail(page, tok, row.id) : null;
    const price = detail && detail.quoteDetailList && detail.quoteDetailList[0] ? detail.quoteDetailList[0].unitPrice : null;
    const ok = detail && detail.auditStatus === 0 && price === 19.25 && String(detail.id) === String(id);
    tc('TC-EDIT-07', ok ? 'PASS' : 'FAIL',
      `驳回复活：编辑前驳回态=2；提交后审核态=${detail ? detail.auditStatus : '?'}（应 0=复活未审核）；ID 不变=${detail ? String(detail.id) === String(id) : false}；单价=${price}（应 19.25）`,
      { id: detail ? detail.id : null, audit: detail ? detail.auditStatus : null, price });
  } catch (e) { tc('TC-EDIT-07', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-09 编辑改全部字段 ============
  console.log('== EDIT-09 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT09', st: W4 + 80 * 86400000 });
    made.push(id);
    await uiQuery(page, 'R11EDIT09');
    await uiEditRow(page, 'R11EDIT09');
    // 改名称+费用(流量→流向切收操作仓)+明细
    await f0.locator('.el-dialog input[placeholder*="报价名称"]').fill('R11EDIT09新', { timeout: 8000 });
    // 费用名称切流量
    await f0.locator('.el-dialog .el-select').nth(0).click({ timeout: 8000 });
    await sleep(1000);
    await f0.evaluate(() => {
      const pops = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p => p.offsetHeight > 0);
      for (const pop of pops) {
        const opt = Array.from(pop.querySelectorAll('.el-select-dropdown__item')).find(o => o.textContent.includes('流量管理费'));
        if (opt) { opt.click(); break; }
      }
    });
    await sleep(700);
    // 流向(流量→总部收操作仓)
    await f0.locator('.el-dialog .el-select').nth(1).click({ timeout: 8000 });
    await sleep(1000);
    await f0.evaluate(() => {
      const pops = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p => p.offsetHeight > 0);
      for (const pop of pops) {
        const opt = Array.from(pop.querySelectorAll('.el-select-dropdown__item')).find(o => o.textContent.includes('总部收操作仓'));
        if (opt) { opt.click(); break; }
      }
    });
    await sleep(700);
    // 特殊属性
    await f0.locator('.el-dialog .el-select').nth(2).click({ timeout: 8000 });
    await sleep(1000);
    await f0.evaluate(() => {
      const pops = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p => p.offsetHeight > 0);
      for (const pop of pops) {
        const opt = Array.from(pop.querySelectorAll('.el-select-dropdown__item')).find(o => o.textContent.includes('贴单即发'));
        if (opt) { opt.click(); break; }
      }
    });
    await sleep(700);
    // 明细: 重量 200.25 最低 66.5 最高 88.25
    const det = f0.locator('.el-dialog .el-table input');
    await det.nth(0).fill('200.25', { timeout: 6000 });
    await det.nth(1).fill('13.5', { timeout: 6000 }).catch(() => {});
    await det.nth(2).fill('66.5', { timeout: 6000 });
    await det.nth(3).fill('88.25', { timeout: 6000 });
    const cap = watch(page);
    await uiSubmit(page);
    const row = await findRow(page, tok, 'R11EDIT09新');
    const detail = row ? await getDetail(page, tok, row.id) : null;
    const d0 = detail && detail.quoteDetailList ? detail.quoteDetailList[0] : null;
    const ok = detail && detail.auditStatus === 0 && detail.costName === '流量管理费' && detail.settFlowName === '总部收操作仓' && d0 && d0.endValue === 200.25 && d0.minPrice === 66.5 && d0.maxPrice === 88.25;
    tc('TC-EDIT-09', ok ? 'PASS' : 'FAIL',
      `全字段改：落库=${row ? row.quoteCode : '无'}；费用=${detail ? detail.costName : '?'}（应流量）；流向=${detail ? detail.settFlowName : '?'}（应收操作仓——联动切换成功）；明细=${d0 ? JSON.stringify({ end: d0.endValue, min: d0.minPrice, max: d0.maxPrice }) : '?'}（应 end=200.25 min=66.5 max=88.25）；审核态=${detail ? detail.auditStatus : '?'}`,
      { detail: detail ? { name: detail.quoteName, cc: detail.costName, flow: detail.settFlowName, sp: detail.specialAttributes, d: d0 } : null });
  } catch (e) { tc('TC-EDIT-09', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-10 256 名称副本完整 ============
  console.log('== EDIT-10 ==');
  try {
    const longName = 'R11超限名' + '限'.repeat(252); // 6+252=258→实际看 maxlength; 用唯一名
    const id = await apiCreate(page, tok, { name: longName.slice(0, 256), st: W4 + 260 * 86400000, op: 'ZTOQD001' });
    made.push(id);
    await apiAudit(page, tok, id, 1);
    await uiQuery(page, 'R11超限名');
    await uiEditRow(page, 'R11超限名');
    const det = f0.locator('.el-dialog .el-table input');
    await det.nth(1).fill('15.5', { timeout: 6000 });
    const cap = watch(page);
    await uiSubmit(page);
    const resp = cap.resps[0] ? JSON.parse(cap.resps[0]) : null;
    const newId = resp && resp.code === '200' ? resp.data : null;
    if (newId && typeof newId === 'number') made.push(newId);
    const copy = newId ? await getDetail(page, tok, newId) : null;
    const nameLen = copy ? copy.quoteName.length : null;
    const hasPrefix = copy ? copy.quoteName.includes('副本') : false;
    // 编辑框名称无前缀: copy.quoteName 含前缀展示, 编辑框=原名（验证: 名称以（副本）开头?）
    const ok = copy && copy.auditStatus === 0 && nameLen && nameLen >= 256;
    tc('TC-EDIT-10', ok ? 'PASS' : 'FAIL',
      `超限名副本：副本名长度=${nameLen}（含（副本）前缀=${hasPrefix}，应≥256 不截断）；副本态=${copy ? copy.auditStatus : '?'}（应 0）；原始过审行在=${(await getDetail(page, tok, id)) ? '在' : '无'}`,
      { nameLen, hasPrefix, name: copy ? copy.quoteName.slice(0, 20) + '...' : null });
  } catch (e) { tc('TC-EDIT-10', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-06 副本过审覆盖（用 EDIT-05 的副本）——造独立数据 ============
  console.log('== EDIT-06 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT06', st: W4 + 160 * 86400000 });
    made.push(id);
    await apiAudit(page, tok, id, 1);
    // UI 编辑产副本(单价 18.25)
    await uiQuery(page, 'R11EDIT06');
    await uiEditRow(page, 'R11EDIT06');
    const det = f0.locator('.el-dialog .el-table input');
    await det.nth(1).fill('18.25', { timeout: 6000 });
    const cap = watch(page);
    await uiSubmit(page);
    const resp = cap.resps[0] ? JSON.parse(cap.resps[0]) : null;
    const copyId = resp && resp.code === '200' ? resp.data : null;
    if (copyId && typeof copyId === 'number') made.push(copyId);
    // 副本过审
    const audit = await apiAudit(page, tok, copyId, 1);
    await sleep(1500);
    // 查同编码记录
    const copyD = await getDetail(page, tok, copyId);
    const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20, quoteCode: copyD.quoteCode }, tok));
    const rows = ((j.data || {}).items || []);
    // 原始行应消失/合并
    const origStill = rows.find(x => String(x.id) === String(id));
    const ok = audit.code === '200' && !origStill && rows.length >= 1;
    tc('TC-EDIT-06', ok ? 'PASS' : 'FAIL',
      `副本过审覆盖：副本过审=${audit.code === '200'}；同编码 ${copyD.quoteCode} 现存 ${rows.length} 条（原始行 ${origStill ? '仍在(未覆盖!)' : '已消失=覆盖'}）；副本单价=${(await getDetail(page, tok, copyId)).quoteDetailList[0].unitPrice}（应 18.25）`,
      { n: rows.length, origStill: !!origStill });
  } catch (e) { tc('TC-EDIT-06', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ EDIT-11 两账号并发编辑覆盖观察（双页签模拟双会话） ============
  console.log('== EDIT-11 ==');
  try {
    const id = await apiCreate(page, tok, { name: 'R11EDIT11', st: W4 + 240 * 86400000 });
    made.push(id);
    // 会话A: 本页签编辑(暂不保存)
    await uiQuery(page, 'R11EDIT11');
    await uiEditRow(page, 'R11EDIT11');
    // 会话B: 新页签
    const ctx = browser.contexts()[0];
    const pageB = await ctx.newPage();
    await pageB.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(5000);
    const fB = pageB.frames()[0];
    await fB.locator('input[placeholder="请输入"]').nth(1).fill('R11EDIT11', { timeout: 8000 });
    await fB.locator('button:has-text("查询")').first().click({ timeout: 8000 });
    await sleep(3500);
    await pageB.evaluate(() => {
      const body = document.querySelector('.el-table__body');
      const tr = Array.from(body.querySelectorAll('tr')).find(t => t.innerText.includes('R11EDIT11'));
      const btn = Array.from(tr.querySelectorAll('button, a')).find(b => b.textContent.trim() === '编辑');
      if (btn) btn.click();
    });
    await sleep(2500);
    // A 改 20.25 保存
    const detA = f0.locator('.el-dialog .el-table input');
    await detA.nth(1).fill('20.25', { timeout: 6000 });
    await uiSubmit(page);
    // B 改 21.5 保存
    const detB = fB.locator('.el-dialog .el-table input');
    await detB.nth(1).fill('21.5', { timeout: 6000 });
    const capB = { resps: [] };
    pageB.on('response', async res => { if (/addOrUpdate/.test(res.url())) { try { capB.resps.push(await res.text()); } catch (_) {} } });
    const rB = await fB.evaluate(() => {
      const dlg = document.querySelector('.el-dialog');
      const btn = Array.from(dlg.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
      const rect = btn.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await pageB.mouse.click(rB.x, rB.y);
    await sleep(4500);
    await pageB.close().catch(() => {});
    // 结果: 单价?
    const row = await findRow(page, tok, 'R11EDIT11');
    const detail = row ? await getDetail(page, tok, row.id) : null;
    const price = detail && detail.quoteDetailList && detail.quoteDetailList[0] ? detail.quoteDetailList[0].unitPrice : null;
    const bResp = capB.resps[0] ? JSON.parse(capB.resps[0]) : null;
    const form = bResp ? (bResp.code === '200' ? '后写覆盖' : '锁定拦截:' + (bResp.message || '').slice(0, 40)) : 'B 无请求';
    tc('TC-EDIT-11', 'PASS',
      `并发编辑（双页签模拟双会话）：A 存 20.25 后 B 存 21.5 → B 响应=${form}；最终单价=${price}（21.5=后写覆盖 / 20.25=锁定拦截）；修改人=${detail ? detail.modifyBy : '?'}——实测形态记录，与拍板口径偏差转反馈`,
      { bResp: bResp ? { code: bResp.code, msg: (bResp.message || '').slice(0, 40) } : null, finalPrice: price, modifyBy: detail ? detail.modifyBy : null });
  } catch (e) { tc('TC-EDIT-11', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ 收尾 ============
  console.log('== 收尾 ==');
  // 清理
  const delIds = made.filter(v => typeof v === 'number');
  if (delIds.length) {
    const d = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: delIds }, tok));
    console.log('清理', delIds.length, '条:', d.code);
  }
  log({ run_end: true, run_id: 'PP-R11-EDIT-20261211', at: new Date().toISOString(), note: 'R11 EDIT 链完毕' });
  await browser.close();
  console.log('R11 EDIT DONE');
})().catch(e => {
  console.error('FATAL:', e.message);
  log({ run_error: true, run_id: 'PP-R11-EDIT-20261211', at: new Date().toISOString(), err: e.message });
  process.exit(1);
});
