const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const f0 = page.frames()[0];
  const tok = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const GW = 'http://gateway-ll.test.ztoeco.com';
  const H = { 'Content-Type': 'application/json', Authorization: tok, authtoken: tok, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
  await f0.locator('button:has-text("导入")').first().click({ timeout: 10000 });
  await new Promise(r => setTimeout(r, 2000));
  await f0.locator('.el-dialog input[type=file]').first().setInputFiles('/tmp/imp01_legal.xlsx', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 2000));
  const pos = await f0.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    const btn = Array.from(d.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
    const rect = btn.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(pos.x, pos.y);
  await new Promise(r => setTimeout(r, 5000));
  const rem = await f0.evaluate(() => !!document.querySelector('.el-overlay-message-box')).catch(() => false);
  if (rem) await f0.evaluate(() => { const m = document.querySelector('.el-overlay-message-box'); const b = Array.from(m.querySelectorAll('button')).find(x => x.textContent.trim() === '取消'); if (b) b.click(); });
  await new Promise(r => setTimeout(r, 1500));
  const rec = await page.evaluate(async ({ gw, headers }) => {
    return await fetch(gw + '/phecda/api/phecda/wbasic/import/findImportFileList', { method: 'POST', headers: headers, body: JSON.stringify({ pageNum: 1, pageSize: 2 }) }).then(r => r.json());
  }, { gw: GW, headers: H });
  const it = ((rec.result || {}).items || [])[0];
  console.log('记录:', it ? it.statusDesc + '/lines=' + it.importLineSize + '/' + (it.errorInfo || '').slice(0, 40) : '无');
  const rows = [];
  const made = [];
  for (const nm of ['R11IMP01A', 'R11IMP01B', 'R11IMP01C']) {
    const j = await page.evaluate(async ({ nm, headers }) => {
      return await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/getPageList', { method: 'POST', headers: headers, body: JSON.stringify({ page: 1, pageSize: 10, quoteName: nm }) }).then(r => r.json());
    }, { nm, headers: H });
    const r = ((j.data || {}).items || [])[0];
    if (r) { rows.push({ nm, code: r.quoteCode, audit: r.auditStatus, range: r.dateRange, flow: r.settFlowName }); made.push(r.id); }
    else rows.push({ nm, found: false });
  }
  console.log('落库:', JSON.stringify(rows));
  const fs = require('fs');
  const allIn = rows.length === 3 && rows.every(x => x.found !== false);
  const allU = rows.every(x => x.found !== false && x.audit === 0);
  const status = (allIn && allU && it && it.statusDesc === '导入成功') ? 'PASS' : 'FAIL';
  fs.appendFileSync('/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl', JSON.stringify({
    tc_id: 'TC-IMP-01', status, at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'ui',
    detail: '合法导入(Excel 日期序列修正)：记录=' + (it ? it.statusDesc + '/lines=' + it.importLineSize : '无') + '；3 行落库=' + rows.filter(x => x.found !== false).length + '/3；全部未审核=' + allU,
    evidence: { rec: it ? { desc: it.statusDesc, lines: it.importLineSize } : null, rows }
  }) + '\n');
  console.log('登记:', status);
  if (made.length) {
    const d = await page.evaluate(async ({ ids, headers }) => {
      return await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/delete', { method: 'POST', headers: headers, body: JSON.stringify({ deleteIds: ids }) }).then(r => r.json());
    }, { ids: made, headers: H });
    console.log('清理:', d.code);
  }
  await browser.close();
})().catch(e => console.log('FATAL:', e.message.slice(0, 80)));
