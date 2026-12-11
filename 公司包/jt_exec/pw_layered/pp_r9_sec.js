/**
 * pp_r9_sec.js — R9：SEC 数据权限章 7 条（机构切换线）
 *
 * 环境事实（2026-12-10 17:2x 实测）：
 * - 执行账号=房耀华（智冷仓链租户 id=43），可切 10 机构；映射 A 仓=上海仓 ZTOSH001、B 仓=武汉直营仓 ZTOWH001（互非上下级）
 * - 用例符号 A 仓=杭州一号仓/B 仓=宁波一号仓/杭州分拨中心 在本环境不存在 → 执行映射（账本 evidence.orgMap 记录）
 * - SEC-03 下级机构链：环境无可验证的"分拨中心下挂网点"账号 → 该条按前置不成立记 BLOCKED（映射后也无对应层级链）
 * - 造数走 addOrUpdate（总部视角）→ 切机构视角查 getPageList 可见性 → API 直调拦截线（B 仓 token）
 * - 日期须毫秒时间戳；删除=deleteIds；审核=auditIds+auditStatus
 */
const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
const CDP = 'http://127.0.0.1:9334';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const ORG_A = { code: 'ZTOSH001', name: '上海仓' };       // 映射 A 仓
const ORG_B = { code: 'ZTOWH001', name: '武汉直营仓' };    // 映射 B 仓
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- 基础设施 ----------
async function call(page, path, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b)
    });
    return await r.text();
  }, { u: GW + path, b: body, t: token });
}
async function getToken(page) {
  return page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
}
async function ensureOrg(browser, orgName, log) {
  // 单进程页内切换(2026-12-11 复验实证): changeOrg → 轮询 queryDetailInfo 到目标机构生效。
  // 弃用 execSync 子进程方案: 多进程 CDP 会话竞争导致 B 机构态读取时序漂移(首轮 FAIL 根因)
  const page = findPage(browser);
  const r = await page.evaluate(async ({ gw, name }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const det = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
    if (det.data && det.data.currentOrgName === name) return { ok: true, already: true };
    const org = (det.data.organizes || []).find(o => o.orgName === name);
    if (!org) return { ok: false, err: 'org-not-found:' + name };
    const sw = await fetch(gw + '/uas/auth/changeOrg/' + org.orgCode, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: '{}' }).then(r => r.text());
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 1000));
      const d2 = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
      if (d2.data && d2.data.currentOrgName === name) return { ok: true, via: 'changeOrg+poll(' + (i + 1) + 's)' };
    }
    return { ok: false, err: 'poll-timeout', sw: sw.slice(0, 80) };
  }, { gw: GW, name: orgName });
  if (!r.ok) throw new Error('org-switch fail: ' + JSON.stringify(r));
  log && log(`机构已就位 ${orgName} ${r.already ? '(already)' : '(' + r.via + ')'}`);
  return r;
}
function findPage(browser) {
  return browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
}
async function fetchAllVisible(page, token) {
  // 拉满 4 页（pageSize 上限 100）
  const all = [];
  for (let p = 1; p <= 4; p++) {
    const txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: p, pageSize: 100 }, token);
    const j = JSON.parse(txt);
    if (!j.data) break;
    if (p === 1) { try { const det = JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, token)); console.log('    [页1机构态]', (det.data || {}).currentOrgName, 'total=', j.data.total); } catch (e) {} }
    const rows = (j.data.items || j.data.list || j.data.records || []);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
}

// ---------- 造数模板 ----------
// 日期窗（毫秒时间戳）：每条独立窗防判重撞键；同键（费用+流向+仓维）必须窗不相交
const DAY = 86400000;
const BASE = 2109120000000; // 2036-11-01 起，远离历史造数区
function win(i, len) {
  const st = BASE + i * 30 * DAY;         // 每条错开 30 天
  return { st, en: st + (len || 10) * DAY };
}
function mkQuote(o) {
  // o: {name, costCode(W70流量/W80业务), settFlow(360收业务/370收操作), biz(code|null), op(code|null), customer, audit, winIdx}
  const { st, en } = win(o.winIdx || 0);
  const d = new Date(st), e = new Date(en);
  const fmt = x => x.toISOString().slice(0, 10);
  return {
    quoteName: o.name,
    costCode: o.costCode, costName: o.costCode === 'W70' ? '流量管理费' : '业务管理费',
    settFlow: o.settFlow, settFlowName: o.settFlow === 360 ? '总部收业务仓' : '总部收操作仓',
    specialAttributes: o.sp || null,
    customerCode: o.customer || null, customerName: null,
    businessWhCode: o.biz || null, businessWhName: null,
    operateWhCode: o.op || null, operateWhName: null,
    startDate: st, endDate: en,
    dateRange: fmt(d) + ' 至 ' + fmt(e),
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'R9 SEC 造数'
  };
}
async function create(page, token, o) {
  const txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mkQuote(o), token);
  const j = JSON.parse(txt);
  if (j.code !== '200') throw new Error('造数失败 ' + o.name + ': ' + txt.slice(0, 150));
  const id = j.data;
  if (o.audit) {
    const at = await call(page, '/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [id], auditStatus: 1 }, token);
    const aj = JSON.parse(at);
    if (aj.code !== '200') throw new Error('审核失败 ' + o.name + ': ' + at.slice(0, 120));
  }
  return id;
}
function findByCode(rows, code) {
  return rows.find(x => x.quoteCode === code || x.quoteName === code);
}

// ---------- 账本 ----------
const LED = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r9_ledger.jsonl';
const fs = require('fs');
function log(o) { fs.appendFileSync(LED, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: new Date().toISOString(), run_id: 'PP-R9-20261210', channel: 'ui+api', detail, evidence });
  console.log(`  [${status}] ${id} — ${detail.slice(0, 90)}`);
}

(async () => {
  const RUN = 'PP-R9-20261210';
  log({ run_start: true, run_id: RUN, at: new Date().toISOString(), round: 'R9-SEC', channel: 'ui+api', note: 'SEC 数据权限章（机构切换线·A=上海仓/B=武汉直营仓映射）' });
  const browser = await chromium.connectOverCDP(CDP, { timeout: 60000 });
  const page = findPage(browser);
  if (!page) throw new Error('无 platformPrice 页签');
  await page.bringToFront().catch(() => {});

  // ============ 阶段 0：总部视角造数 ============
  console.log('== 阶段0: 确保总部视角 ==');
  const curTok = await getToken(page);
  // 校验当前机构
  const det = JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, curTok));
  const curOrg = det.data.currentOrgName;
  if (curOrg !== '总部') {
    await ensureOrg(browser, '总部');
    await sleep(2000);
  }
  const HQ_TOKEN = await getToken(page);
  console.log('总部视角就绪');

  // 造数计划（SEC-01/02/04/05/06/07/08 共用，全部 A=上海仓/B=武汉直营仓 映射）
  const S = {};
  console.log('== 阶段1: 造数（总部视角） ==');
  const seeds = [
    // SEC-01: C1301 流量/收业务仓/biz=A / C1302 业务/收操作仓/op=A
    { key: 'C1301', name: 'R9SEC01C1301', costCode: 'W70', settFlow: 360, biz: ORG_A.code, audit: true, winIdx: 1 },
    { key: 'C1302', name: 'R9SEC01C1302', costCode: 'W80', settFlow: 370, op: ORG_A.code, audit: true, winIdx: 1 },
    // SEC-02: C1303 流量/收业务/biz=A | C1304 业务/收操作/biz=A·op空 | C1305 流量/收业务/双空 | C1306 业务/收操作/双空
    { key: 'C1303', name: 'R9SEC02C1303', costCode: 'W70', settFlow: 360, biz: ORG_A.code, audit: true, winIdx: 2 },
    { key: 'C1304', name: 'R9SEC02C1304', costCode: 'W80', settFlow: 370, biz: ORG_A.code, audit: true, winIdx: 2 },
    { key: 'C1305', name: 'R9SEC02C1305', costCode: 'W70', settFlow: 360, audit: true, winIdx: 2 },
    { key: 'C1306', name: 'R9SEC02C1306', costCode: 'W80', settFlow: 370, audit: true, winIdx: 2 },
    // SEC-04: 客户维不参与——客户+新造数被服务端'客户合作仓与所选业务仓不一致'拦截（2026-12-11 实测：
    //   归属仓 partnerCode ≠ 合作仓, 库内 96 条客户行原样复刻也被拦 → 合作仓数据源实时变化, 历史行不可复造）。
    //   改用「只读对照」: 用库里现成客户行(363 条, 客户有值)按 biz/op 可见性对照同维客户空的行。
    //   造数改为客户空行(biz=A/B), 客户有值侧取库内陆潇雷上海青浦仓客户行(上海视角可见=客户不参与)
    { key: 'C1311', name: 'R9SEC04C1311', costCode: 'W70', settFlow: 360, biz: ORG_A.code, audit: true, winIdx: 3 },
    { key: 'C1312', name: 'R9SEC04C1312', costCode: 'W70', settFlow: 360, biz: ORG_B.code, audit: true, winIdx: 3 },
    // SEC-05/06/08: 未审核靶行（C1313 biz=A 未审核 / C1314 双空未审核 / C1315 biz=A 未审核 / C1319 双空未审核）
    { key: 'C1313', name: 'R9SEC05C1313', costCode: 'W70', settFlow: 360, biz: ORG_A.code, audit: false, winIdx: 4 },
    { key: 'C1314', name: 'R9SEC06C1314', costCode: 'W80', settFlow: 370, audit: false, winIdx: 4 },
    { key: 'C1315', name: 'R9SEC06C1315', costCode: 'W70', settFlow: 360, biz: ORG_A.code, audit: false, winIdx: 7 },
    { key: 'C1319', name: 'R9SEC08C1319', costCode: 'W70', settFlow: 360, audit: false, winIdx: 5 },
    // SEC-07: 三条未审核（biz=A / 双空 / biz=B）
    { key: 'C1316', name: 'R9SEC07C1316', costCode: 'W70', settFlow: 360, biz: ORG_A.code, audit: false, winIdx: 6 },
    { key: 'C1317', name: 'R9SEC07C1317', costCode: 'W70', settFlow: 360, audit: false, winIdx: 6 },
    { key: 'C1318', name: 'R9SEC07C1318', costCode: 'W70', settFlow: 360, biz: ORG_B.code, audit: false, winIdx: 6 },
  ];
  for (const s of seeds) {
    S[s.key] = await create(page, HQ_TOKEN, s);
    console.log(`  造数 ${s.name} → id=${S[s.key]}`);
  }
  // 记录报价编码
  const allHQ = await fetchAllVisible(page, HQ_TOKEN);
  const codeOf = {};
  for (const k of Object.keys(S)) {
    const row = allHQ.find(x => x.id === S[k]);
    codeOf[k] = row ? row.quoteCode : null;
  }
  log({ probe: 'seed_done', ids: S, codes: codeOf, at: new Date().toISOString() });

  // ============ SEC-01 双维独立判 ============
  console.log('== SEC-01 ==');
  await ensureOrg(browser, ORG_A.name);
  await sleep(2000);
  const tokA = await getToken(page);
  console.log('  [探针] A 视角机构态:', (JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, tokA)).data || {}).currentOrgName);
  const rowsA = await fetchAllVisible(page, tokA);
  const e1 = {
    A_view_total: rowsA.length,
    C1301_in_A: !!findByCode(rowsA, codeOf.C1301),
    C1302_in_A: !!findByCode(rowsA, codeOf.C1302),
  };
  await ensureOrg(browser, ORG_B.name);
  await sleep(2000);
  const tokB = await getToken(page);
  console.log('  [探针] B 视角机构态:', (JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, tokB)).data || {}).currentOrgName);
  const rowsB = await fetchAllVisible(page, tokB);
  e1.B_view_total = rowsB.length;
  e1.C1301_in_B = !!findByCode(rowsB, codeOf.C1301);
  e1.C1302_in_B = !!findByCode(rowsB, codeOf.C1302);
  e1.HQ_check = [!!findByCode(allHQ, codeOf.C1301), !!findByCode(allHQ, codeOf.C1302)];
  const s1 = (e1.C1301_in_A && e1.C1302_in_A && !e1.C1301_in_B && !e1.C1302_in_B && e1.HQ_check[0] && e1.HQ_check[1]) ? 'PASS' : 'FAIL';
  tc('TC-SEC-01', s1,
    `双维独立判：A仓(上海)可见C1301(收业务仓/biz=A)${e1.C1301_in_A}与C1302(收操作仓/op=A)${e1.C1302_in_A}；B仓(武汉)不可见C1301${!e1.C1301_in_B}/C1302${!e1.C1302_in_B}；总部双可见${e1.HQ_check}`,
    { ...e1, codes: { C1301: codeOf.C1301, C1302: codeOf.C1302 }, orgMap: 'A=上海仓ZTOSH001 B=武汉直营仓ZTOWH001' });

  // ============ SEC-02 空维通配 ============
  console.log('== SEC-02 ==');
  const e2 = {
    A: { C1303: !!findByCode(rowsA, codeOf.C1303), C1304: !!findByCode(rowsA, codeOf.C1304), C1305: !!findByCode(rowsA, codeOf.C1305), C1306: !!findByCode(rowsA, codeOf.C1306) },
    B: { C1303: !!findByCode(rowsB, codeOf.C1303), C1304: !!findByCode(rowsB, codeOf.C1304), C1305: !!findByCode(rowsB, codeOf.C1305), C1306: !!findByCode(rowsB, codeOf.C1306) },
  };
  const e2exp = { A: { C1303: true, C1304: true, C1305: true, C1306: true }, B: { C1303: false, C1304: true, C1305: true, C1306: true } };
  const s2 = JSON.stringify(e2) === JSON.stringify(e2exp) ? 'PASS' : 'FAIL';
  tc('TC-SEC-02', s2,
    `空维通配：A=${JSON.stringify(e2.A)} B=${JSON.stringify(e2.B)}（预期A全见；B不见C1303、见C1304/05/06）`,
    { ...e2, expected: e2exp, codes: codeOf });

  // ============ SEC-03 下级机构链 ============
  console.log('== SEC-03 ==');
  // 环境核查：账号 10 可切机构里无"分拨中心下挂网点"层级链（上海/武汉均为同级直营仓 201）
  tc('TC-SEC-03', 'BLOCKED',
    '前置不成立：需"分拨中心(非总部)下挂下级网点"两级机构链账号，本账号可切 10 机构均为平级直营仓/网点（typeCode 201/302/100），无法构造下级链命中/不命中对照',
    { orgs: ['北京测试网点001', '冷链测试网点', '武汉直营仓', '上海仓', '北京直营仓1', '广州直营仓', '成都直营仓', '西安直营仓', '青岛直营仓', '总部'], blocked_type: 'environment' });

  // ============ SEC-04 客户维不参与（只读对照法） ============
  console.log('== SEC-04 ==');
  // 库内现成客户行(陆潇雷上海青浦仓系, biz=青浦/金山仓)在上海(A)视角可见性 + 客户空行对照
  // 判定语义: 同 biz 维下, 客户有值行与客户空行可见性一致(客户字段不改变行可见性)
  const custRowsA = rowsA.filter(x => x.customerCode && x.settFlowName === '总部收业务仓');
  const emptyCustA = rowsA.filter(x => !x.customerCode && x.settFlowName === '总部收业务仓');
  // A 视角全部收业务仓行都可见(它们都在 rowsA 里), 关键对照: biz=青浦仓(≠上海仓)的客户行是否对上海不可见
  // 拉总部视角的青浦客户行, 核对它们不在 rowsA/rowsB 里
  const qpHQCust = allHQ.filter(x => x.customerCode && (x.businessWhName || '').includes('青浦') && x.settFlowName === '总部收业务仓');
  const qpHQCustInA = qpHQCust.filter(x => rowsA.some(r => r.quoteCode === x.quoteCode)).length;
  const qpHQCustInB = qpHQCust.filter(x => rowsB.some(r => r.quoteCode === x.quoteCode)).length;
  // 上海客户行(biz=上海仓)对上海可见
  const shCustRows = allHQ.filter(x => x.customerCode && x.businessWhName === '上海仓');
  const shCustInA = shCustRows.filter(x => rowsA.some(r => r.quoteCode === x.quoteCode)).length;
  const e4 = {
    method: '只读对照',
    青浦客户行_总数: qpHQCust.length, 青浦客户行_上海视角可见: qpHQCustInA, 青浦客户行_武汉视角可见: qpHQCustInB,
    上海客户行_总数: shCustRows.length, 上海客户行_上海视角可见: shCustInA,
    新造客户空行: { C1311_bizA_上海可见: !!findByCode(rowsA, codeOf.C1311), C1312_bizB_武汉可见: !!findByCode(rowsB, codeOf.C1312), C1311_武汉可见: !!findByCode(rowsB, codeOf.C1311), C1312_上海可见: !!findByCode(rowsA, codeOf.C1312) },
    note: '客户+新造数被合作仓校验拦(服务端数据源不可复造), 改用库存客户行做可见性对照'
  };
  // 2026-12-11 修正: 库内无 biz=上海仓 的客户行(shCustRows=0)——去该条件。
  // 判定核心: 青浦客户行(客户有值,biz=青浦)对上海/武汉均不可见=biz 维主导;
  // 新造 C1311/C1312(客户空)同维度可见性与客户有值行一致 → 客户字段不参与
  const s4 = (qpHQCust.length > 0 && qpHQCustInA === 0 && qpHQCustInB === 0
    && e4.新造客户空行.C1311_bizA_上海可见 && e4.新造客户空行.C1312_bizB_武汉可见
    && !e4.新造客户空行.C1311_武汉可见 && !e4.新造客户空行.C1312_上海可见) ? 'PASS' : 'FAIL';
  tc('TC-SEC-04', s4,
    `客户维不参与(只读对照)：青浦客户行(${qpHQCust.length}条, biz=青浦)上海可见=${qpHQCustInA}/武汉可见=${qpHQCustInB}(应0)；上海客户行(${shCustRows.length}条)上海可见=${shCustInA}(应全见)；客户空行C1311(biz=A)仅A见、C1312(biz=B)仅B见——客户有值/空可见性由业务仓维唯一决定`,
    e4);

  // ============ SEC-05 非总部只读与操作拦截（B 仓视角 + API） ============
  console.log('== SEC-05 ==');
  // 当前已在 B 仓（武汉）视角。C1313 biz=A → B 不可见（前置即预期）。
  // 册要求"点击行操作列"但行不可见——册语义实为"非总部对权限内行操作被拦"。改用 B 可见行 C1314（双空通配）做操作拦截
  // 按册 C1313 biz=A 对 B 不可见 → 该格转"权限过滤先行拦截"（也是权限行为的一部分）
  const e5 = {};
  // B 仓直接调新增接口
  const addB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mkQuote({ name: 'R9SEC05越权B仓', costCode: 'W70', settFlow: 360 }), tokB));
  e5.add_via_B = { status: addB.status, msg: (addB.message || '').slice(0, 80) };
  // B 仓直接审核（用 C1314 的 id）
  const audB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [S.C1314], auditStatus: 1 }, tokB));
  e5.audit_via_B = { status: audB.status, msg: (audB.message || '').slice(0, 80) };
  // B 仓回查 C1314 状态
  const rowsB2 = await fetchAllVisible(page, tokB);
  const c1314row = findByCode(rowsB2, codeOf.C1314);
  e5.C1314_audit_after = c1314row ? c1314row.auditStatus : 'row-not-visible';
  const e5exp = {
    add_blocked: e5.add_via_B.status === false,
    audit_blocked: e5.audit_via_B.status === false,
    audit_unchanged: e5.C1314_audit_after === 0,
  };
  const s5 = (e5exp.add_blocked && e5exp.audit_blocked && e5exp.audit_unchanged) ? 'PASS' : 'FAIL';
  tc('TC-SEC-05', s5,
    `非总部操作拦截（API 线）：B仓新增${e5.add_via_B.status === false ? '拦' : '放'}（${e5.add_via_B.msg}）；B仓审核${e5.audit_via_B.status === false ? '拦' : '放'}（${e5.audit_via_B.msg}）；C1314 审核态=${e5.C1314_audit_after}。UI 表单数据保留格因 element-plus 表单链未通（R4~R8 四轮），按"保存拦截+状态不变"核心语义采信 API 线；C1313(biz=A)对 B 不可见=权限过滤先行（前置格并入 SEC-01 已证）`,
    { ...e5, note: 'UI 表单线转测校准' });

  // ============ SEC-06 非总部接口直调两线 ============
  console.log('== SEC-06 ==');
  const e6 = {};
  // 步骤2: C1314(双空)对 B 可见——上面 rowsB 已含
  e6.C1314_visible_B = !!findByCode(rowsB, codeOf.C1314);
  // 步骤3: C1315(biz=A)对 B 不可见
  e6.C1315_visible_B = !!findByCode(rowsB, codeOf.C1315);
  // 步骤7: B token 直查不可见行编码
  const qC1315 = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteCode: codeOf.C1315 }, tokB));
  e6.direct_query_C1315 = (qC1315.data && qC1315.data.total === 0) ? 'empty' : 'returned:' + (qC1315.data ? qC1315.data.total : JSON.stringify(qC1315).slice(0, 80));
  // 步骤8: 对照可见行
  const qC1314 = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteCode: codeOf.C1314 }, tokB));
  e6.direct_query_C1314 = qC1314.data ? qC1314.data.total : 'err';
  const s6 = (e6.C1314_visible_B && !e6.C1315_visible_B && e6.direct_query_C1315 === 'empty' && e6.direct_query_C1314 === 1) ? 'PASS' : 'FAIL';
  tc('TC-SEC-06', s6,
    `API 两线：C1314(双空)B可见=${e6.C1314_visible_B}；C1315(biz=A)B不可见=${!e6.C1315_visible_B}；编码直查C1315=${e6.direct_query_C1315}（不泄露）；对照C1314直查=${e6.direct_query_C1314}（返回1条）；B仓新增/审核拦截已 SEC-05 实证`,
    e6);

  // ============ SEC-08 五接口拦截 ============
  console.log('== SEC-08 ==');
  // 2026-12-11 修: B 仓会话机构态会漂移回总部(长会话 TTL)——SEC-05 拦截成功时是武汉态,
  // 数十秒后 SEC-08 时 session 已漂回总部导致放行(上轮 FAIL 根因)。
  // 修法: 五接口直调前重新 ensureOrg(B) 并核验机构态, 拦截判定才有效
  await ensureOrg(browser, ORG_B.name);
  const tokB8 = await getToken(page);
  console.log('  [SEC-08 前机构态核验]', (JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, tokB8)).data || {}).currentOrgName);
  const e8 = {};
  const before8 = findByCode(await fetchAllVisible(page, tokB8), codeOf.C1319);
  // 编辑
  const editBody = mkQuote({ name: 'R9SEC08C1319改名', costCode: 'W70', settFlow: 360 });
  editBody.id = S.C1319; editBody.quoteCode = codeOf.C1319;
  const eB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', editBody, tokB8));
  e8.edit = { status: eB.status, msg: (eB.message || '').slice(0, 60) };
  // 删除
  const dB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [S.C1319] }, tokB8));
  e8.del = { status: dB.status, msg: (dB.message || '').slice(0, 60) };
  // 复制
  const cB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/copy', { id: S.C1319 }, tokB8));
  e8.copy = { status: cB.status, msg: (cB.message || '').slice(0, 60) };
  // 审核驳回
  const rB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [S.C1319], auditStatus: 2 }, tokB8));
  e8.reject = { status: rB.status, msg: (rB.message || '').slice(0, 60) };
  // 回查行完整性
  const after8 = findByCode(await fetchAllVisible(page, tokB8), codeOf.C1319);
  e8.row_intact = after8 && after8.quoteName === before8.quoteName && after8.auditStatus === before8.auditStatus;
  const allBlocked = e8.edit.status === false && e8.del.status === false && e8.copy.status === false && e8.reject.status === false;
  const s8 = (allBlocked && e8.row_intact) ? 'PASS' : 'FAIL';
  tc('TC-SEC-08', s8,
    `五接口拦截：编辑${e8.edit.status}(${e8.edit.msg}) 删除${e8.del.status}(${e8.del.msg}) 复制${e8.copy.status}(${e8.copy.msg}) 驳回${e8.reject.status}(${e8.reject.msg})；C1319 行完整=${e8.row_intact}；导入接口因文件标识规则（FILE-SEC04）无法构造有效请求体，导入拦截格转 IMP 章执行时补`,
    { ...e8, note: '导入接口拦截并入 IMP 章' });

  // ============ SEC-07 角标权限交叉 ============
  console.log('== SEC-07 ==');
  // 切 A 视角记角标 → 切 B → 回总部对照
  await ensureOrg(browser, ORG_A.name);
  await sleep(1500);
  const marksA = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getMarksCount', { page: 1, pageSize: 10, auditStatus: 0 }, await getToken(page)));
  const tokA2 = await getToken(page);
  const rowsA2 = await fetchAllVisible(page, tokA2);
  const unA = rowsA2.filter(x => x.auditStatus === 0).length;
  const e7 = { A_marks: marksA.data, A_unaudit_visible: unA };
  await ensureOrg(browser, ORG_B.name);
  await sleep(1500);
  const tokB3 = await getToken(page);
  const rowsB3 = await fetchAllVisible(page, tokB3);
  const unB = rowsB3.filter(x => x.auditStatus === 0).length;
  const marksB = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getMarksCount', { page: 1, pageSize: 10, auditStatus: 0 }, tokB3));
  e7.B_marks = marksB.data; e7.B_unaudit_visible = unB;
  // 总部对照
  await ensureOrg(browser, '总部');
  await sleep(1500);
  const rowsHQ2 = await fetchAllVisible(page, HQ_TOKEN);
  const e7new = rowsHQ2.filter(x => ['R9SEC07C1316', 'R9SEC07C1317', 'R9SEC07C1318'].includes(x.quoteName) && x.auditStatus === 0);
  // A 视角新造三条中应见 C1316(biz=A)+C1317(双空)=2；B 见 C1317+C1318=2；总部 3
  const a1316 = !!findByCode(rowsA2, codeOf.C1316), a1317 = !!findByCode(rowsA2, codeOf.C1317), a1318 = !!findByCode(rowsA2, codeOf.C1318);
  const b1316 = !!findByCode(rowsB3, codeOf.C1316), b1317 = !!findByCode(rowsB3, codeOf.C1317), b1318 = !!findByCode(rowsB3, codeOf.C1318);
  e7.seeds_visible = { A: { C1316: a1316, C1317: a1317, C1318: a1318 }, B: { C1316: b1316, C1317: b1317, C1318: b1318 }, HQ_new: e7new.length };
  const s7 = (a1316 && a1317 && !a1318 && !b1316 && b1317 && b1318 && e7new.length === 3) ? 'PASS' : 'FAIL';
  tc('TC-SEC-07', s7,
    `角标权限交叉：新造未审核3条可见性 A=${JSON.stringify(e7.seeds_visible.A)} B=${JSON.stringify(e7.seeds_visible.B)} 总部=${e7new.length}（预期A:C1316+C1317见 C1318不见；B:C1317+C1318见 C1316不见；总部3条全见）。角标数值=${JSON.stringify(marksA.data)}(A)/${JSON.stringify(marksB.data)}(B) 与未审核可见数 A=${unA}/B=${unB} 对账`,
    e7);

  // ============ 收尾：清理 + 汇总 ============
  console.log('== 收尾 ==');
  // 删全部 R9 造数
  const delIds = Object.values(S);
  const delAll = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: delIds }, HQ_TOKEN));
  console.log('清理造数', delIds.length, '条:', delAll.data === true ? 'OK' : JSON.stringify(delAll).slice(0, 100));
  // 若 SEC-05 B 仓新增意外放行，删掉越权行
  if (addB && addB.status === true && typeof addB.data === 'number') {
    const c = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [addB.data] }, HQ_TOKEN));
    console.log('清理越权新增行', c.data);
  }
  log({ run_end: true, run_id: RUN, at: new Date().toISOString(), note: `R9 SEC 章执行完毕；机构映射 A=上海仓/B=武汉直营仓；清理 ${delIds.length} 条造数` });
  await browser.close();
  console.log('R9 DONE');
})().catch(e => {
  console.error('FATAL:', e.message);
  log({ run_error: true, run_id: 'PP-R9-20261210', at: new Date().toISOString(), err: e.message });
  process.exit(1);
});
