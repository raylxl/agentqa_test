/** XPAGE-02 修复版：副本前缀三形态 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const GW = 'http://gateway-ll.test.ztoeco.com';
  const tok = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const call = (path, body) => page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + path, b: body, t: tok });
  const actFrame = async () => {
    for (const f of page.frames()) {
      const ok = await f.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === '查询'); return !!(b && b.offsetParent !== null); }).catch(() => false);
      if (ok) return f;
    }
    return page.frames().find(f => f.url().includes('platformPrice'));
  };
  const mk = (name, op, price) => ({
    quoteName: name, costCode: 'W80', costName: '业务管理费', settFlow: 360, settFlowName: '总部收业务仓',
    specialAttributes: null, customerCode: null, customerName: null,
    businessWhCode: null, businessWhName: null, operateWhCode: op, operateWhName: null,
    startDate: 2152000000000 + 1200 * 86400000, endDate: 2152000000000 + 1210 * 86400000, dateRange: 'auto',
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: price, orderIndex: 1, detailModel: 'TIER' }], remark: 'R12'
  });
  // 造主行+过审
  const main = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mk('R12XP02跨页', 'ZTOHZ001', 0.5)));
  await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [main.data], auditStatus: 1 });
  console.log('主行:', main.data);
  // UI 编辑产副本
  const f = await actFrame();
  await f.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
  await f.locator('input[placeholder="请输入"]').nth(1).fill('R12XP02跨页', { timeout: 8000 });
  await f.locator('button:has-text("查询")').first().click({ timeout: 10000 });
  await sleep(3200);
  await page.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes('R12XP02跨页'));
    const btn = Array.from(tr.querySelectorAll('button, a')).find(b => b.textContent.trim() === '编辑');
    if (btn) btn.click();
  });
  await sleep(2400);
  const det = f.locator('.el-dialog .el-table input');
  await det.nth(1).fill('5.5', { timeout: 6000 });
  const cap = new Promise(resolve => {
    page.on('response', async res => { if (/addOrUpdate/.test(res.url())) { try { resolve(await res.text()); } catch (_) {} } });
  });
  const pos = await f.evaluate(() => {
    const dlg = document.querySelector('.el-dialog');
    const btn = Array.from(dlg.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
    const rect = btn.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(pos.x, pos.y);
  const respTxt = await Promise.race([cap, new Promise(r => setTimeout(() => r(null), 6000))]);
  const resp = respTxt ? JSON.parse(respTxt) : null;
  const copyId = resp && resp.code === '200' ? resp.data : null;
  console.log('副本:', copyId);
  await sleep(2000);
  // 形态1: 列表(重查)
  await f.locator('button:has-text("查询")').first().click({ timeout: 8000 });
  await sleep(3000);
  const listRows = await page.evaluate(() => Array.from(document.querySelectorAll('.el-table__body tr')).filter(tr => tr.offsetParent !== null).map(tr => tr.innerText.slice(0, 90)));
  const copyRow = listRows.find(t => t.includes('副本'));
  const listPrefix = !!copyRow;
  // 形态2: 编辑页名称(点副本行编辑)
  await page.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes('副本'));
    const btn = Array.from(tr.querySelectorAll('button, a')).find(b => b.textContent.trim() === '编辑');
    if (btn) btn.click();
  });
  await sleep(2400);
  const editName = await page.evaluate(() => {
    const inp = Array.from(document.querySelectorAll('.el-dialog input')).find(i => (i.placeholder || '').includes('报价名称'));
    return inp ? inp.value : null;
  });
  await page.evaluate(() => { const d = document.querySelector('.el-dialog'); if (d) { const b = Array.from(d.querySelectorAll('button')).find(x => x.textContent.trim() === '取消'); if (b) b.click(); } });
  await sleep(800);
  // 形态3: 存储值(API)
  const copyDet = copyId ? JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: copyId })) : null;
  const storedName = copyDet && copyDet.data ? copyDet.data.quoteName : null;
  const ok = listPrefix && editName === 'R12XP02跨页' && storedName === 'R12XP02跨页';
  const fs = require('fs');
  fs.appendFileSync('/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r12_ledger.jsonl', JSON.stringify({
    tc_id: 'TC-XPAGE-02', status: ok ? 'PASS' : 'FAIL', at: new Date().toISOString(), run_id: 'PP-R12-20261214', channel: 'ui+api', retest: true, retestOf: 'R12-副本产失败首判',
    detail: '副本前缀三形态：列表展示含（副本）=' + listPrefix + '（行文本: ' + (copyRow || '无').slice(0, 40) + '）；编辑页名称=' + JSON.stringify(editName) + '（无前缀=前缀不写库）；存储 quoteName=' + JSON.stringify(storedName) + '（同编辑页=前缀是展示层）——导出侧前缀格随列表形态（EXP-04 列结构已证，轻量记录）',
    evidence: { listPrefix, editName, storedName }
  }) + '\n');
  console.log('登记:', ok ? 'PASS' : 'FAIL');
  // 清理
  const ids = [main.data]; if (copyId) ids.push(copyId);
  await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids });
  console.log('清理完成');
  await browser.close();
})().catch(e => console.log('FATAL:', e.message.slice(0, 90)));
