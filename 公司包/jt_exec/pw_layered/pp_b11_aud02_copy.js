/**
 * B11 补证 · P2b：TC-AUD-02 真副本链的 modifyBy 直接取证
 *
 * 与 v2 的 P2 区别：
 *   v2 的 P2 对**未审核**记录编辑保存 → 原地更新（同 id，不产副本），只能证明"编辑写入 modifyBy 后审核不覆盖"
 *   本脚本按 AUD-02 册前置：**主报价先审核通过 → 再编辑保存 → 生成未审核副本 → 审核副本**
 *   目标：副本审核后 modifyBy 是否 = 编辑操作人（预期非 null），且 auditTime ≠ modifyTime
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
  'modifyBy', 'modifyTime', 'createBy', 'createTime', 'costCode', 'settFlow', 'startDate', 'endDate'];
const pick = o => { if (!o) return null; const r = {}; for (const f of KEEP) if (f in o) r[f] = o[f]; return r; };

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
      headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(bb),
    });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });

  const detail = async id => {
    try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d && d.data ? d.data : null; } catch (e) { return null; }
  };
  const org = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; } });
  console.log('机构:', org);
  if (org && org !== '总部') { console.error('非总部，中止'); process.exit(2); }

  const out = { at: new Date().toISOString(), org, ts: TS, evidence_for: 'TC-AUD-02 真副本链 B11 补证', steps: {} };

  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20 }));
  const items = (q1 && q1.data && q1.data.items) || [];
  const seed = items.find(r => r.costCode === 'W80' && r.settFlow === 360) || items[0];
  const tpl = await detail(seed.id);

  const mkBody = (name, s, e) => {
    const bd = JSON.parse(JSON.stringify(tpl));
    for (const k of ['id', 'quoteCode', 'auditBy', 'auditTime', 'modifyBy', 'modifyTime',
      'createBy', 'createTime', 'updateBy', 'updateTime', 'auditStatus',
      'costName', 'settFlowName', 'businessWhName', 'operateWhName', 'specialAttributeName',
      'dateRange', 'quoteDetailContent', 'version']) delete bd[k];
    Object.assign(bd, {
      quoteName: name, costCode: 'W80', settFlow: 360,
      startDate: s, endDate: e, customerCode: null, businessWhCode: null,
      operateWhCode: 'ZTOXA001', remark: 'B11CHK2', auditStatus: 0,
    });
    const src = (tpl.quoteDetailList && tpl.quoteDetailList[0]) || {};
    bd.quoteDetailList = [{ unitPrice: 0.5, beginValue: 0, endValue: 100, minPrice: null, maxPrice: null, detailModel: src.detailModel || 'TIER', orderIndex: 1 }];
    return bd;
  };
  const findByName = async name => {
    const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 100, quoteName: name }));
    const list = (q && q.data && q.data.items) || [];
    return list.filter(x => x.quoteName === name || (x.quoteName || '').indexOf(name) >= 0);
  };

  // S1 建主报价
  const nm = `B11副主${TS}`;
  const r1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate',
    mkBody(nm, Date.now() + 600 * D, Date.now() + 610 * D)));
  console.log('S1 建主:', r1.statusCode || r1.code, r1.message);
  let rows = await findByName(nm);
  const main = rows[0];
  out.steps.s1_create = { name: nm, code: r1.statusCode || r1.code, id: main && main.id };
  if (!main) { fs.writeFileSync(`${OUTDIR}/B11_补证_AUD02副本_${TS}.json`, JSON.stringify(out, null, 2)); process.exit(5); }
  out.steps.s1_before = { id: main.id, f: pick(await detail(main.id)) };
  console.log('S1 主报价:', JSON.stringify(out.steps.s1_before.f));

  // S2 主报价审核通过
  const ar = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [main.id] }));
  await sleep(1500);
  out.steps.s2_main_audited = { code: ar.statusCode || ar.code, msg: ar.message, f: pick(await detail(main.id)) };
  console.log('S2 主审核后:', JSON.stringify(out.steps.s2_main_audited.f));

  // S3 已审核主报价 → 编辑保存 → 应生成未审核副本
  const det = await detail(main.id);
  const eb = JSON.parse(JSON.stringify(det));
  eb.endDate = Date.now() + 620 * D;
  eb.auditStatus = 1;           // 送原状态，让后端按"已审核编辑→产副本"处理
  const r3 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb));
  console.log('S3 编辑已审核记录:', r3.statusCode || r3.code, r3.message);
  out.steps.s3_edit = { code: r3.statusCode || r3.code, msg: r3.message };
  await sleep(2000);

  rows = await findByName(nm);
  out.steps.s3_rows_after_edit = rows.map(x => ({ id: x.id, code: x.quoteCode, name: x.quoteName, audit: x.auditStatus }));
  console.log('S3 编辑后行数:', rows.length, JSON.stringify(out.steps.s3_rows_after_edit).slice(0, 300));

  // S4 找副本（名称含"副本"或未审核那条）
  let cp = rows.find(x => (x.quoteName || '').indexOf('副本') >= 0)
    || rows.find(x => x.auditStatus === 0)
    || null;
  if (!cp) {
    console.log('S4 未产生副本行——记录本事实');
    out.steps.s4_copy = null;
    out.steps.note = '已审核主报价编辑保存后未产生副本行（列表仍 1 行），副本机制未触发';
  } else {
    const dc = await detail(cp.id);
    out.steps.s4_copy_before = { id: cp.id, name: cp.quoteName, f: pick(dc) };
    console.log('S4 副本:', cp.quoteName, '| id=', cp.id, '|', JSON.stringify(out.steps.s4_copy_before.f));

    // S5 审核副本
    const ac = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [cp.id] }));
    await sleep(1500);
    out.steps.s5_copy_audited = { code: ac.statusCode || ac.code, msg: ac.message, f: pick(await detail(cp.id)) };
    console.log('S5 副本审核后:', JSON.stringify(out.steps.s5_copy_audited.f));

    const cb = out.steps.s4_copy_before.f, ca = out.steps.s5_copy_audited.f;
    out.verdict = {
      modifyBy_before_audit: cb.modifyBy,
      modifyBy_after_audit: ca.modifyBy,
      modifyTime_before: cb.modifyTime,
      modifyTime_after: ca.modifyTime,
      auditTime: ca.auditTime,
      audit_overwrote_modify: cb.modifyBy !== ca.modifyBy || cb.modifyTime !== ca.modifyTime,
      conclusion: (cb.modifyBy === ca.modifyBy && cb.modifyTime === ca.modifyTime)
        ? '审核未改写 modifyBy/modifyTime（B11 口径成立）'
        : '审核改写了 modifyBy/modifyTime（B11 口径被推翻）',
    };
    console.log('\n判定:', JSON.stringify(out.verdict, null, 2));
  }

  const p = `${OUTDIR}/B11_补证_AUD02副本_${TS}.json`;
  fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
  console.log('==== 完成 ====', p);
  await page.close().catch(() => { });
  await b.close().catch(() => { });
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
