const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const f0 = page.frames()[0];
  const tok = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  // API 造一条未审核行
  const made = await page.evaluate(async ({ tok }) => {
    const body = {
      quoteName: 'R11EDIT01', costCode: 'W80', costName: '业务管理费', settFlow: 360, settFlowName: '总部收业务仓',
      specialAttributes: null, customerCode: null, customerName: null,
      businessWhCode: null, businessWhName: null, operateWhCode: 'ZTOXA001', operateWhName: null,
      startDate: 2127398400000, endDate: 2128262400000, dateRange: '2037-06-01 至 2037-06-10',
      detailModel: 'TIER', menuCode: 301,
      quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }],
      remark: 'R11 EDIT'
    };
    const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: tok, authtoken: tok, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(body)
    }).then(r => r.json());
    return r.data;
  }, { tok });
  console.log('造行 id:', made);
  // 查询区 fill 名称(主 frame 查询区)
  const nameInput = f0.locator('input[placeholder*="报价名称"]').first();
  await nameInput.fill('R11EDIT01', { timeout: 8000 }).catch(async e => {
    console.log('f0 fill err, 主页面 fill');
    await page.locator('input[placeholder*="报价名称"]').first().fill('R11EDIT01', { timeout: 8000 });
  });
  await f0.locator('button:has-text("查询")').first().click({ timeout: 8000 });
  await new Promise(r => setTimeout(r, 3000));
  const rows = await f0.evaluate(() => {
    const tbl = document.querySelector('.el-table');
    if (!tbl) return 'no-tbl';
    const trs = Array.from(tbl.querySelectorAll('.el-table__row'));
    return trs.map(tr => tr.innerText.slice(0, 70).replace(/\n/g, '|'));
  });
  console.log('查询后行:', JSON.stringify(rows.slice(0, 3)));
  // 保存 id 供清理
  console.log('CLEANUP_ID=' + made);
  await browser.close();
})().catch(e => console.log('FATAL:', e.message.slice(0, 80)));
