const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // 找可见 frame
  let f = null;
  for (const fr of page.frames()) {
    const ok = await fr.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === '查询'); return !!(b && b.offsetParent !== null); }).catch(() => false);
    if (ok) { f = fr; break; }
  }
  // 清查询条件
  await f.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
  await f.locator('input[placeholder="请输入"]').nth(1).fill('').catch(() => {});
  await f.locator('button:has-text("查询")').first().click({ timeout: 10000 });
  await sleep(3000);
  // 勾选第 1 行(真实点击 checkbox)
  const before = await f.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    const tr = tb.querySelector('tr');
    const cb = tr.querySelector('.el-checkbox');
    if (cb) cb.click();
    return new Promise(r => setTimeout(() => {
      const checked = document.querySelectorAll('.el-table__body .el-checkbox.is-checked').length;
      r(checked);
    }, 800));
  });
  // 翻页(btn-next)
  await f.evaluate(() => { const b = document.querySelector('.el-pagination .btn-next'); if (b) b.click(); });
  await sleep(3000);
  // 第二页勾选状态: is-checked 数
  const after = await f.evaluate(() => document.querySelectorAll('.el-table__body .el-checkbox.is-checked').length);
  // 回页 1
  await f.evaluate(() => { const b = document.querySelector('.el-pagination .btn-prev'); if (b) b.click(); });
  await sleep(2000);
  // 回页 1 后勾选还在吗(选中保留性)
  const back = await f.evaluate(() => document.querySelectorAll('.el-table__body .el-checkbox.is-checked').length);
  console.log('勾选: 翻页前=' + before + ' 翻页后(第2页)=' + after + ' 回页1=' + back);
  // 判定: 册预期"翻页清勾选"= 翻页后已勾选不保留。第 2 页 0 勾选 + 回页 1 也 0 = 清空
  const cleared = after === 0 && back === 0;
  const fs = require('fs');
  fs.appendFileSync('/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl', JSON.stringify({
    tc_id: 'TC-LST-06', status: cleared ? 'PASS' : 'FAIL', at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'ui', retest: true, retestOf: 'R11-is-checked 精确断言',
    detail: '翻页清勾选(精确断言 is-checked)：勾选 1 行→翻页后第 2 页 is-checked=' + after + '→回页 1 is-checked=' + back + '（0=已选不保留=清空）',
    evidence: { before, after, back }
  }) + '\n');
  console.log('登记:', cleared ? 'PASS' : 'FAIL');
  await browser.close();
})().catch(e => console.log('FATAL:', e.message.slice(0, 80)));
