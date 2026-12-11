const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const GW = 'http://gateway-ll.test.ztoeco.com';
  const hdr = () => page.evaluate(() => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    return { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
  });
  // 1. 总部
  await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const det = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
    if (det.data.currentOrgName !== '总部') {
      const org = (det.data.organizes || []).find(o => o.orgName === '总部');
      await fetch(gw + '/uas/auth/changeOrg/' + org.orgCode, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: '{}' });
      await new Promise(r => setTimeout(r, 2000));
    }
  }, { gw: GW });
  // 2. 造数+审核
  const made = await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const H = { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
    const body = {
      quoteName: 'R9终探C1301', costCode: 'W70', costName: '流量管理费', settFlow: 360, settFlowName: '总部收业务仓',
      specialAttributes: null, customerCode: null, customerName: null,
      businessWhCode: 'ZTOSH001', businessWhName: null, operateWhCode: null, operateWhName: null,
      startDate: 2121081600000, endDate: 2121945600000, dateRange: '2037-03-15 至 2037-03-25',
      detailModel: 'TIER', menuCode: 301,
      quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }],
      remark: '终探'
    };
    const r = await fetch(gw + '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', { method: 'POST', headers: H, body: JSON.stringify(body) }).then(r => r.json());
    if (r.code === '200') {
      await fetch(gw + '/phecda/api/cwbms/quotePlatformFee/audit', { method: 'POST', headers: H, body: JSON.stringify({ auditIds: [r.data], auditStatus: 1 }) });
    }
    return r.data;
  }, { gw: GW });
  console.log('造数+审核 id:', made);
  // 3. 切武汉
  await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const H = { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
    const det = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: H, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
    const org = (det.data.organizes || []).find(o => o.orgName === '武汉直营仓');
    await fetch(gw + '/uas/auth/changeOrg/' + org.orgCode, { method: 'POST', headers: H, body: '{}' });
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 1000));
      const d2 = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: H, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
      if (d2.data && d2.data.currentOrgName === '武汉直营仓') break;
    }
  }, { gw: GW });
  // 4. 4 页查
  const out = await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const H = { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
    const all = [];
    for (let p = 1; p <= 4; p++) {
      const resp = await fetch(gw + '/phecda/api/cwbms/quotePlatformFee/getPageList', { method: 'POST', headers: H, body: JSON.stringify({ page: p, pageSize: 100 }) }).then(r => r.json());
      const rows = ((resp.data || {}).items || []);
      all.push(...rows);
      if (rows.length < 100) break;
    }
    const hit = all.find(x => (x.quoteName || '') === 'R9终探C1301');
    return { n: all.length, hit: !!hit };
  }, { gw: GW });
  console.log('武汉视角(造数+审核后):', JSON.stringify(out));
  // 5. 清理
  await page.evaluate(async ({ gw, made }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const H = { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
    const det = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: H, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
    if (det.data.currentOrgName !== '总部') {
      const org = (det.data.organizes || []).find(o => o.orgName === '总部');
      await fetch(gw + '/uas/auth/changeOrg/' + org.orgCode, { method: 'POST', headers: H, body: '{}' });
      await new Promise(r => setTimeout(r, 2000));
    }
    await fetch(gw + '/phecda/api/cwbms/quotePlatformFee/delete', { method: 'POST', headers: H, body: JSON.stringify({ deleteIds: [made, 92597] }) });
  }, { gw: GW, made });
  console.log('清理完成');
  await browser.close();
})().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
