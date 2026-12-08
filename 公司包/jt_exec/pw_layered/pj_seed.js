/**
 * pj_seed.js — 派件费基准数据批量造数（接口直调 createBase + baseQuoteAuditPass 过审）
 * 模板来源：PJTEST-A1（id=334984，用户手工建，详情接口 getBaseQuoteEditInfo 实抓 87 字段）
 * 造数清单（对齐 17 条用例前置）：
 *   ①TESTE2A 生效中「否」（EDIT 基准）
 *   ②TESTD3A 待审核「否」（DUP 基准——用例执行时建第二路「是」）
 *   ③TESTI5C 待审核「是」（IMP 判重并存基准）
 *   ④TESTB9A×3 空值（BACK 存量——isSingleSmallReceipt 不传=null；生效中一条+待审核一条，另加已失效一条）
 *   ⑤TESTB9A 生效中「是」+并存「否」（BACK 甲乙）+待审核「是」（BACK 丙）
 * 通道：页面上下文 fetch 桥（完整头：token/authtoken/PlatformCode/client-Type）
 */
const { chromium } = require('playwright');

const TOKEN_KEY = 'MICRO_APP_MAIN_TOKEN_KEY';
const GW = 'http://gateway-ll.test.ztoeco.com';

async function api(f, path, body) {
  return f.evaluate(async ({ u, b }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b)
    });
    const t = await r.text();
    return { status: r.status, text: t.slice(0, 1200) };
  }, { u: GW + path, b: body });
}

// 基于 A1 模板的造数体（87 字段对齐 A1 真实结构）
function mkBody(opts) {
  const {
    quoteName, isSingleSmallReceipt, // null=空值（BACK 存量）
    startTime = '2027-01-05', endTime = '2027-01-31',
    renewalPrice = 1.13
  } = opts;
  const body = {
    quoteName,
    costCodeValue: '派件费',
    isSingleSmallReceipt: isSingleSmallReceipt === undefined ? null : isSingleSmallReceipt,
    settFlow: '30',
    settFlowValue: '总部收网点',
    costCode: '40',
    // 适用机构=总部（A1 同款）
    useAreaDetailList: [{ orgType: 10, remark: null, quoteCode: null, label: '总部', value: '999999', quoteId: null }],
    useAreaDetailCode: '999999',
    useOrgType: 10,
    // 寄件区域类型=全国（A1 同款）
    operationOrgType: 10,
    operationOrgTypeValue: '全国',
    operationAreaDetailCode: '-1',
    operationAreaDetailName: '全国',
    operationAreaDetailList: [{ orgType: 10, remark: null, quoteCode: null, label: '全国', value: '-1', quoteId: null }],
    directDelivery: 0,
    productType: [{ label: '全部', value: '-1' }],
    // 通用维度=全部（A1 同款）
    receiptType: [{ label: '全部', value: '-1' }],
    goodsType: [{ label: '全部', value: '-1' }],
    productTypeValue: '-1',
    productTypeNewCodes: null,
    deliveryMode: [{ label: '全部', value: '-1' }],
    deliveryModeValue: '-1',
    serviceModeValue: '-1',
    // 计费
    calcMode: 10,
    calcModeProcess: 10,
    costProcess: 10,
    segmentParam: 10,
    quoteType: 0,
    menuCode: 1003,
    // 生效区间（quoteDetails 分段）
    quoteDetailList: [{
      beginValue: 0.00, endValue: 999999.99, renewalPrice,
      beginValue2: null, endValue2: null,
      orderLevel: 0,
      startTime, endTime,
      relationAreaDetailList: [{ orgType: 10, label: '全国', value: '-1' }],
      relationAreaDetailCode: '-1',
      deleteFlag: 0
    }],
    minStartTime: startTime, maxEndTime: endTime,
    rangeDate: startTime + ' 至 ' + endTime,
    remark: 'AI 造数 2026-12-08（派件费 3.31 R3）'
  };
  return body;
}

// 待审核→生效中：baseQuoteAuditPass（id）
async function audit(f, id) {
  return api(f, '/phecda/api/quote/baseQuoteAuditPass', { id, quoteId: id });
}

(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 15; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) { if (fr.url().includes('basePrice1')) { f = fr; break; } }
    if (f) break;
  }
  if (!f) { console.log('页面未就绪'); process.exit(1); }

  const results = [];
  const create = async (opts) => {
    const r1 = await api(f, '/phecda/api/quote/createBase', mkBody(opts));
    let created = null;
    try { created = JSON.parse(r1.text); } catch (e) {}
    const ok = r1.status === 200 && created && (created.status === true || created.statusCode === 'SYS000');
    results.push({ name: opts.quoteName, small: opts.isSingleSmallReceipt, create: ok, resp: r1.text.slice(0, 120) });
    if (ok && created && created.result && typeof created.result === 'object') {
      results[results.length - 1].id = created.result.id || created.result;
    }
    return results[results.length - 1];
  };

  // ①EDIT 基准：TESTE2A 否（建后过审→生效中）
  const e2a = await create({ quoteName: 'PJTEST-E2A-否-生效中', isSingleSmallReceipt: 0, startTime: '2027-02-05', endTime: '2027-02-28', renewalPrice: 1.13 });
  if (e2a.create && e2a.id) { const a = await audit(f, typeof e2a.id === 'number' ? e2a.id : null); e2a.audit = a.text.slice(0, 80); }

  // ②DUP 基准：TESTD3A 否（待审核——用例跑时建第二路）
  await create({ quoteName: 'PJTEST-D3A-否-基准', isSingleSmallReceipt: 0, startTime: '2027-03-01', endTime: '2027-03-31', renewalPrice: 1.27 });

  // ③IMP 基准：TESTI5C 是（判重并存）
  await create({ quoteName: 'PJTEST-I5C-是-基准', isSingleSmallReceipt: 1, startTime: '2027-05-15', endTime: '2027-05-25', renewalPrice: 1.31 });

  // ④BACK 存量空值（isSingleSmallReceipt 不传）
  await create({ quoteName: 'PJTEST-B9A-空-生效中', isSingleSmallReceipt: undefined, startTime: '2027-09-05', endTime: '2027-09-30', renewalPrice: 2.17 });
  await create({ quoteName: 'PJTEST-B9A-空-待审核', isSingleSmallReceipt: undefined, startTime: '2027-09-05', endTime: '2027-09-30', renewalPrice: 2.19 });

  // ⑤BACK 甲乙丙（生效中是/并存否/待审核是）
  const bj = await create({ quoteName: 'PJTEST-B9A-甲-是-生效中', isSingleSmallReceipt: 1, startTime: '2027-09-05', endTime: '2027-09-30', renewalPrice: 2.37 });
  if (bj.create && bj.id) { const a2 = await audit(f, typeof bj.id === 'number' ? bj.id : null); bj.audit = a2.text.slice(0, 80); }
  await create({ quoteName: 'PJTEST-B9A-乙-否-并存', isSingleSmallReceipt: 0, startTime: '2027-09-05', endTime: '2027-09-30', renewalPrice: 2.41 });
  await create({ quoteName: 'PJTEST-B9A-丙-是-待审核', isSingleSmallReceipt: 1, startTime: '2027-09-05', endTime: '2027-09-30', renewalPrice: 2.43 });

  console.log('=== 造数结果 ===');
  for (const r of results) {
    console.log(JSON.stringify({ name: r.name, small: r.small, create: r.create, id: r.id || '-', audit: r.audit || '-', resp: r.create ? '' : r.resp }));
  }
  // 终验：列表查询 PJTEST 全量
  const chk = await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: 'PJTEST', pageNo: 1, pageSize: 30 });
  let chkJ = null;
  try { chkJ = JSON.parse(chk.text.length > 380 ? (await f.evaluate(async ({ u, b }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + '/phecda/api/quote/getBaseQuoteList', b: { quoteName: 'PJTEST', pageNo: 1, pageSize: 30 } })) : chk.text); } catch (e) {}
  if (chkJ && chkJ.result) {
    const items = chkJ.result.items || [];
    console.log('=== 列表终验 total=' + chkJ.result.total + ' ===');
    for (const it of items) {
      console.log([it.quoteName, '小票=' + (it.isSingleSmallReceipt === null || it.isSingleSmallReceipt === undefined ? '空' : (it.isSingleSmallReceipt === 1 ? '是' : '否')), 'audit=' + it.auditStatus, it.rangeDate].join(' | '));
    }
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });
