// 任务页签表格列=序号/文件服务/文件名称——是通用任务中心。行内容含状态+下载链接。
// 等任务生成完（导出 761 行~25-60s），然后读表格行全文
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice')); if (fr && await fr.locator('.el-table__header-wrapper th').count().catch(() => 0) >= 5) break; }
  const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice'));
  await fr.locator('button', { hasText: '导出' }).first().click();
  await page.waitForTimeout(2500);
  await page.locator('.el-message-box button:has-text("确认")').first().click();
  await page.waitForTimeout(8000);
  const pages = ctx.pages();
  const taskPage = pages.find(p => p.url().includes('taskTemplateTable'));
  if (!taskPage) { console.log('NO-TASKPAGE'); process.exit(1); }
  // 轮询任务表格行（出现"下载"或状态完成）
  let doneRow = null;
  for (let i = 0; i < 15; i++) {
    await taskPage.waitForTimeout(6000);
    const rows = await taskPage.locator('.el-table__body-wrapper tbody tr').allInnerTexts().catch(() => []);
    const first = rows[0] || '';
    if (/下载|成功|完成/.test(first)) { doneRow = first; break; }
  }
  console.log('doneRow=', JSON.stringify(doneRow && doneRow.slice(0, 300)));
  // 点第一行"下载"按钮（若有）
  if (doneRow) {
    const dlBtn = taskPage.locator('.el-table__body-wrapper tbody tr').first().locator('button:has-text("下载"), a:has-text("下载")').first();
    if (await dlBtn.count()) {
      const [dl] = await Promise.all([
        taskPage.waitForEvent('download', { timeout: 60000 }).catch(() => null),
        dlBtn.click()
      ]);
      if (dl) {
        const p = '/tmp/pp_export_test.xlsx';
        await dl.saveAs(p);
        const fs = require('fs');
        const st = fs.statSync(p);
        console.log('downloaded=', p, st.size, 'bytes');
      } else console.log('download-event 未捕获（可能直接 XHR 下载）');
    }
  }
  await page.close(); await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
