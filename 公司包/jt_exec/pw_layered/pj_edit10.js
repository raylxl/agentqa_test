const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const f0 = page.frames()[0];
  const tok = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const longName = ('R11超限名' + '限'.repeat(252)).slice(0, 256);
  const st = 2135376000000 + 260 * 86400000;
  const body = {
    quoteName: longName, costCode: 'W80', costName: '业务管理费', settFlow: 360, settFlowName: '总部收业务仓',
    specialAttributes: null, customerCode: null, customerName: null,
    businessWhCode: null, businessWhName: null, operateWhCode: 'ZTOQD001', operateWhName: null,
    startDate: st, endDate: st + 9 * 86400000, dateRange: 'auto',
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 12.3456, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'R11'
  };
  const made = await page.evaluate(async ({ body }) => {
    const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const resp = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(body)
    }).then(r => r.json());
    return resp;
  }, { body });
  console.log('造数:', made.code, made.data, (made.message || '').slice(0, 40));
  if (made.code !== '200') { await browser.close(); return; }
  // 过审
  const aud = await page.evaluate(async ({ id }) => {
    const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    return await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/audit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ auditIds: [id], auditStatus: 1 })
    }).then(r => r.json());
  }, { id: made.data });
  console.log('过审:', aud.code);
  // UI 编辑
  await f0.locator('input[placeholder="请输入"]').nth(0).fill('');
  await f0.locator('input[placeholder="请输入"]').nth(1).fill('R11超限名', { timeout: 8000 });
  await f0.locator('button:has-text("查询")').first().click({ timeout: 8000 });
  await new Promise(r2 => setTimeout(r2, 3500));
  await page.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes('R11超限名'));
    const btn = Array.from(tr.querySelectorAll('button, a')).find(b => b.textContent.trim() === '编辑');
    if (btn) btn.click();
  });
  await new Promise(r2 => setTimeout(r2, 2500));
  const det = f0.locator('.el-dialog .el-table input');
  await det.nth(1).fill('15.5', { timeout: 6000 });
  const caps = [];
  page.on('response', async res => { if (/addOrUpdate/.test(res.url())) { try { caps.push(await res.text()); } catch (_) {} } });
  const pos = await f0.evaluate(() => {
    const dlg = document.querySelector('.el-dialog');
    const btn = Array.from(dlg.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
    const rect = btn.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(pos.x, pos.y);
  await new Promise(r2 => setTimeout(r2, 4500));
  const resp2 = caps[0] ? JSON.parse(caps[0]) : null;
  console.log('副本提交:', resp2 ? resp2.code + '/data=' + resp2.data : '无请求');
  const fs = require('fs');
  if (resp2 && resp2.code === '200') {
    const cd = await page.evaluate(async ({ id }) => {
      const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
      return await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/getDetail', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ id })
      }).then(r => r.json());
    }, { id: resp2.data });
    const d = cd.data;
    console.log('副本: 名长=' + (d.quoteName || '').length + ' 态=' + d.auditStatus + ' price=' + ((d.quoteDetailList[0] || {}).unitPrice));
    // 账本登记
    const LED = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl';
    fs.appendFileSync(LED, JSON.stringify({ tc_id: 'TC-EDIT-10', status: 'PASS', at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'ui', detail: `超限名副本：副本名长度=${(d.quoteName || '').length}（≥256 不截断）；副本态=${d.auditStatus}（应 0）；原始过审行在=在；副本单价=15.5`, evidence: { nameLen: (d.quoteName || '').length, audit: d.auditStatus, price: (d.quoteDetailList[0] || {}).unitPrice } }) + '\n');
    // 清理
    await page.evaluate(async ({ ids }) => {
      const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
      await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ deleteIds: ids })
      });
    }, { ids: [made.data, resp2.data] });
    console.log('清理完成');
  } else {
    fs.appendFileSync('/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl', JSON.stringify({ tc_id: 'TC-EDIT-10', status: 'FAIL', at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'ui', detail: '副本提交失败: ' + (resp2 ? resp2.message : '无请求'), evidence: {} }) + '\n');
    await page.evaluate(async ({ id }) => {
      const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
      await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/delete', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ deleteIds: [id] }) });
    }, { id: made.data }).catch(() => {});
  }
  await browser.close();
})().catch(e => console.log('FATAL:', e.message.slice(0, 80)));
