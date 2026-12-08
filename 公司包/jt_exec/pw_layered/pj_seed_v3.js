/**
 * pj_seed_v3.js — 精准重建 2 条"生效中"（E2A 否/甲 是）：v1 简化体+settFlow/costCode 补键 → createBase → auditPass
 */
const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';

async function api(f, path, body) {
  return f.evaluate(async ({ u, b }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b)
    });
    return await r.text();
  }, { u: GW + path, b: body });
}

function mkBody(opts) {
  const { quoteName, isSingleSmallReceipt, startTime, endTime, renewalPrice } = opts;
  return {
    quoteName,
    costCodeValue: '派件费',
    costCode: '40',
    isSingleSmallReceipt,
    settFlow: '30',
    settFlowValue: '总部收网点',
    useAreaDetailList: [{ orgType: 10, remark: null, quoteCode: null, label: '总部', value: '999999', quoteId: null }],
    useAreaDetailCode: '999999',
    useOrgType: 10,
    operationOrgType: 10,
    operationOrgTypeValue: '全国',
    operationAreaDetailCode: '-1',
    operationAreaDetailName: '全国',
    operationAreaDetailList: [{ orgType: 10, remark: null, quoteCode: null, label: '全国', value: '-1', quoteId: null }],
    directDelivery: 0,
    productType: [{ label: '全部', value: '-1' }],
    receiptType: [{ label: '全部', value: '-1' }],
    goodsType: [{ label: '全部', value: '-1' }],
    productTypeValue: '-1',
    productTypeNewCodes: null,
    deliveryMode: [{ label: '全部', value: '-1' }],
    deliveryModeValue: '-1',
    serviceModeValue: '-1',
    serviceMode: [{ label: '全部', value: '-1' }],
    calcMode: 10,
    calcModeProcess: 10,
    costProcess: 10,
    segmentParam: 10,
    quoteType: 0,
    menuCode: 1003,
    quoteDetailList: [{
      beginValue: 0.00, endValue: 999999.99, renewalPrice,
      beginValue2: null, endValue2: null,
      orderLevel: 0,
      startTime, endTime,
      relationAreaDetailList: [{ orgType: 10, remark: null, quoteCode: null, label: '全国', value: '-1', quoteId: null }],
      relationAreaDetailCode: '-1'
    }],
    minStartTime: startTime, maxEndTime: endTime,
    rangeDate: startTime + ' 至 ' + endTime,
    remark: 'AI 造数 R4 v3（补 settFlow/costCode 键）'
  };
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
  const targets = [
    mkBody({ quoteName: 'PJTEST-E2A-否-生效中', isSingleSmallReceipt: 0, startTime: '2027-02-05', endTime: '2027-02-28', renewalPrice: 1.13 }),
    mkBody({ quoteName: 'PJTEST-B9A-甲-是-生效中', isSingleSmallReceipt: 1, startTime: '2027-09-05', endTime: '2027-09-30', renewalPrice: 2.37 })
  ];
  for (const body of targets) {
    const cr = await api(f, '/phecda/api/quote/createBase', body);
    let cj = null; try { cj = JSON.parse(cr); } catch (e) {}
    console.log('造', body.quoteName, cj && cj.status === true ? 'OK' : cr.slice(0, 90));
    if (cj && cj.status !== true) continue;
    await new Promise(r => setTimeout(r, 1500));
    const lj = JSON.parse(await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: body.quoteName, pageNo: 1, pageSize: 5 })).result;
    const it = (lj.items || []).find(x => x.quoteName === body.quoteName && x.auditStatus === 0);
    if (it) {
      const ar = await api(f, '/phecda/api/quote/baseQuoteAuditPass', { quoteIds: [it.id] });
      let aj = null; try { aj = JSON.parse(ar); } catch (e) {}
      console.log('  过审', it.id, aj && aj.status === true ? 'OK' : ar.slice(0, 90));
    }
  }
  const all = JSON.parse(await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: 'PJTEST', pageNo: 1, pageSize: 30 })).result.items;
  const a1 = all.find(x => x.quoteName === 'PJTEST-A1');
  const d3 = all.find(x => x.quoteName === 'PJTEST-D3A-否-基准');
  const e2 = all.find(x => x.id === 335013);
  if (e2) console.log('v3E2A: productType=' + JSON.stringify(e2.productType) + ' serviceMode=' + JSON.stringify(e2.serviceMode) + ' opList=' + JSON.stringify(e2.operationAreaDetailList).slice(0, 50));
  if (a1 && d3) {
    const diffs = [];
    for (const k of Object.keys(a1)) {
      const va = JSON.stringify(a1[k]), vd = JSON.stringify(d3[k]);
      if (va !== vd && va !== 'null' && vd !== 'null') diffs.push(k + ': A1=' + va.slice(0, 30) + ' D3=' + vd.slice(0, 30));
    }
    console.log('=== A1 vs D3 非空差异 ===');
    diffs.forEach(d => console.log('  ' + d));
  }
  await new Promise(r => setTimeout(r, 2000));
  const fin = JSON.parse(await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: 'PJTEST', pageNo: 1, pageSize: 30 })).result;
  console.log('=== 终态 total=' + fin.total + ' ===');
  for (const it of fin.items) {
    console.log([it.quoteName, '小票=' + (it.isSingleSmallReceiptName || '?'), it.auditStatus === 1 ? '生效中' : '待审核', it.rangeDate].join(' | '));
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });
