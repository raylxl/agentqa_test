/**
 * B11 补证：TC-AUD-01 / AUD-02 / AUD-06 的 modifyBy 取证（v2 修正参数类型）
 *
 * v1 失败根因（S208 参数转换异常）：日期字段是**毫秒时间戳 number**，v1 传了 "YYYY-MM-DD" 字符串；
 * 明细列表键名是 quoteDetailList（非 detailList），明细字段为 beginValue/endValue/unitPrice。
 *
 * 口径（B11：审核不改变修改人）：
 *   - 只新增未编辑过 → 审核后 modifyBy 应保持原值（未编辑过则为 null）
 *   - 副本（编辑保存产物）→ 审核后 modifyBy 应= 那次编辑的操作人（非 null）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const OUTDIR = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TS = Date.now().toString().slice(-6);
const D = 24 * 3600 * 1000;

const KEEP = ['id', 'quoteCode', 'quoteName', 'auditStatus', 'auditBy', 'auditTime',
  'modifyBy', 'modifyTime', 'createBy', 'createTime', 'updateBy', 'updateTime',
  'costCode', 'costName', 'settFlow', 'settFlowName', 'version', 'startDate', 'endDate'];

function pick(o) {
  if (!o) return null;
  const r = {};
  for (const f of KEEP) if (f in o) r[f] = o[f];
  return r;
}

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 60000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);

  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  if (!token) { console.error('无 token'); process.exit(3); }

  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: tt, authtoken: tt,
        PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc',
      },
      body: JSON.stringify(bb),
    });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });

  const detail = async id => {
    try {
      const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id }));
      return d && d.data ? d.data : null;
    } catch (e) { return null; }
  };

  const org = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; } });
  console.log('机构:', org);
  if (org && org !== '总部') { console.error('非总部，中止'); process.exit(2); }

  const out = { at: new Date().toISOString(), org, ts: TS, evidence_for: 'B11 补证 WB-07', steps: {} };

  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20 }));
  const items = (q1 && q1.data && q1.data.items) || [];
  const seed = items.find(r => r.costCode === 'W80' && r.settFlow === 360) || items[0];
  if (!seed) { console.error('无种子'); process.exit(4); }
  const tpl = await detail(seed.id);
  console.log('种子:', seed.quoteName, '| costCode=', tpl.costCode, 'settFlow=', tpl.settFlow);

  // 构造新增体：清空只读/系统字段，日期用毫秒时间戳
  const mkBody = (name, startMs, endMs) => {
    const bd = JSON.parse(JSON.stringify(tpl));
    // 清掉系统回填字段
    for (const k of ['id', 'quoteCode', 'auditBy', 'auditTime', 'modifyBy', 'modifyTime',
      'createBy', 'createTime', 'updateBy', 'updateTime', 'auditStatus',
      'costName', 'settFlowName', 'businessWhName', 'operateWhName', 'specialAttributeName',
      'dateRange', 'quoteDetailContent', 'version']) {
      delete bd[k];
    }
    bd.quoteName = name;
    bd.costCode = 'W80';
    bd.settFlow = 360;
    bd.startDate = startMs;
    bd.endDate = endMs;
    bd.customerCode = null;
    bd.businessWhCode = null;
    bd.operateWhCode = 'ZTOXA001';
    bd.remark = 'B11CHK';
    bd.auditStatus = 0;
    // 明细重建（清 id/quoteId）
    const src = (tpl.quoteDetailList && tpl.quoteDetailList[0]) || {};
    bd.quoteDetailList = [{
      unitPrice: 0.5,
      beginValue: 0,
      endValue: 100,
      minPrice: null,
      maxPrice: null,
      detailModel: src.detailModel || 'TIER',
      orderIndex: 1,
    }];
    return bd;
  };

  const findByName = async name => {
    const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList',
      { page: 1, pageSize: 100, quoteName: name }));
    const list = (q && q.data && q.data.items) || [];
    return list.find(x => x.quoteName === name) || list[0] || null;
  };

  // ===== P1：新增 → 审核；观察 modifyBy 是否被审核改写 ====
  const nm1 = `B11新增${TS}`;
  const r1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate',
    mkBody(nm1, Date.now() + 500 * D, Date.now() + 510 * D)));
  console.log('P1 新增:', r1.statusCode || r1.code, r1.message);
  out.steps.p1_create = { name: nm1, code: r1.statusCode || r1.code, msg: r1.message };

  let row1 = await findByName(nm1);
  if (!row1) {
    console.error('P1 新增后查不到');
    fs.writeFileSync(`${OUTDIR}/B11_补证_modifyBy_${TS}.json`, JSON.stringify(out, null, 2));
    process.exit(5);
  }
  out.steps.p1_before = { id: row1.id, code: row1.quoteCode, f: pick(await detail(row1.id)) };
  console.log('P1 审核前 :', JSON.stringify(out.steps.p1_before.f));

  const ar1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [row1.id] }));
  out.steps.p1_audit = { code: ar1.statusCode || ar1.code, msg: ar1.message, data: ar1.data };
  console.log('P1 审核  :', ar1.statusCode || ar1.code, ar1.message);

  await sleep(1500);
  out.steps.p1_after = { id: row1.id, f: pick(await detail(row1.id)) };
  console.log('P1 审核后:', JSON.stringify(out.steps.p1_after.f));

  // ===== P2：新增 → 编辑保存（产副本）→ 副本审核；副本 modifyBy 应=编辑人 ====
  const nm2 = `B11副本${TS}`;
  const r2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate',
    mkBody(nm2, Date.now() + 520 * D, Date.now() + 530 * D)));
  console.log('P2 新增:', r2.statusCode || r2.code, r2.message);
  const row2 = await findByName(nm2);
  out.steps.p2_create = { name: nm2, code: r2.statusCode || r2.code, id: row2 && row2.id };

  if (row2) {
    const det2 = await detail(row2.id);
    out.steps.p2_before_edit = { id: row2.id, f: pick(det2) };
    console.log('P2 编辑前:', JSON.stringify(out.steps.p2_before_edit.f));

    // 编辑保存：改 endDate
    const eb = JSON.parse(JSON.stringify(det2));
    eb.endDate = Date.now() + 545 * D;
    eb.auditStatus = 0;
    const r3 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb));
    console.log('P2 编辑保存:', r3.statusCode || r3.code, r3.message);
    out.steps.p2_edit = { code: r3.statusCode || r3.code, msg: r3.message };
    await sleep(1200);

    // 查编辑后列表：应出现 原始行 + 副本行
    const q2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList',
      { page: 1, pageSize: 100, quoteName: nm2 }));
    const rows2 = (q2 && q2.data && q2.data.items) || [];
    out.steps.p2_after_edit_rows = rows2.map(x => ({
      id: x.id, code: x.quoteCode, name: x.quoteName, audit: x.auditStatus,
    }));
    console.log('P2 编辑后行:', rows2.length, JSON.stringify(out.steps.p2_after_edit_rows).slice(0, 260));

    // 找未审核的那条（副本）
    const cp = rows2.find(x => x.auditStatus === 0) || rows2[0];
    if (cp) {
      const dcp = await detail(cp.id);
      out.steps.p2_copy_before = { id: cp.id, name: cp.quoteName, f: pick(dcp) };
      console.log('P2 副本审核前:', JSON.stringify(out.steps.p2_copy_before.f));

      const ar2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [cp.id] }));
      out.steps.p2_audit = { code: ar2.statusCode || ar2.code, msg: ar2.message };
      console.log('P2 副本审核:', ar2.statusCode || ar2.code, ar2.message);

      await sleep(1500);
      out.steps.p2_copy_after = { id: cp.id, f: pick(await detail(cp.id)) };
      console.log('P2 副本审核后:', JSON.stringify(out.steps.p2_copy_after.f));
    }
  }

  // ===== P3：批量审核 2 条（AUD-03 同构复验）=====
  const ids3 = [];
  for (let i = 0; i < 2; i++) {
    const nmx = `B11批${TS}${String.fromCharCode(65 + i)}`;
    const rr = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate',
      mkBody(nmx, Date.now() + (550 + i * 15) * D, Date.now() + (560 + i * 15) * D)));
    const f = await findByName(nmx);
    if (f) ids3.push(f.id);
    console.log(`P3 新增 ${String.fromCharCode(65 + i)}:`, rr.statusCode || rr.code);
  }
  if (ids3.length) {
    out.steps.p3_before = [];
    for (const id of ids3) out.steps.p3_before.push({ id, f: pick(await detail(id)) });
    console.log('P3 审核前:', JSON.stringify(out.steps.p3_before.map(x => x.f && x.f.modifyBy)));

    const br = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: ids3 }));
    out.steps.p3_audit = { code: br.statusCode || br.code, msg: br.message, ids: ids3 };
    await sleep(1800);

    out.steps.p3_after = [];
    for (const id of ids3) out.steps.p3_after.push({ id, f: pick(await detail(id)) });
    console.log('P3 审核后:', JSON.stringify(out.steps.p3_after.map(x => x.f)));
  }

  const p = `${OUTDIR}/B11_补证_modifyBy_${TS}.json`;
  fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
  console.log('\n==== 完成 ====', p);
  await page.close().catch(() => { });
  await b.close().catch(() => { });
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
