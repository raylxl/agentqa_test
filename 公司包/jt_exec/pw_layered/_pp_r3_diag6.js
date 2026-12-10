// 全字段就位+无校验错误+仍无保存请求！问题出在「确定」按钮点击本身——
// R2 经验：**行操作真实 click 触发 Vue，force click 不触发**——footer「确定」也是 Vue @click！
// 试真实 click（非 force）
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  let reqs = [];
  page.on('request', r => { if (/quotePlatformFee\//.test(r.url()) && r.method() === 'POST') reqs.push({ url: r.url().slice(55, 130), body: (r.postData() || '').slice(0, 300) }); });
  await page.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice')); if (fr && await fr.locator('.el-table__header-wrapper th').count().catch(() => 0) >= 5) break; }
  const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice'));
  await fr.locator('button', { hasText: '新增' }).first().click({ timeout: 10000 });
  await page.waitForTimeout(2500);
  const dlg = page.locator('.el-dialog:visible').first();
  const selects = dlg.locator('.el-select');
  await dlg.locator('input[placeholder="请输入报价名称"]').fill('R3EDIT01副本链', { force: true });
  await selects.nth(1).click({ force: true }); await page.waitForTimeout(1500);
  await page.locator('.el-select-dropdown__item:visible').first().click({ force: true }); await page.waitForTimeout(2000);
  await selects.nth(3).click({ force: true }); await page.waitForTimeout(1000);
  await selects.nth(3).locator('input').first().type('契约自测', { delay: 120 }).catch(async () => {});
  await page.waitForTimeout(2500);
  await page.locator('.el-select-dropdown__item:visible').first().click({ force: true });
  await page.waitForTimeout(2000);
  await selects.nth(4).click({ force: true }); await page.waitForTimeout(2500);
  await page.locator('.el-select-dropdown__item:visible').first().click({ force: true });
  await page.waitForTimeout(2000);
  await dlg.locator('input[placeholder="请选择失效日期"]').fill('2027-03-31', { force: true });
  const tbl = dlg.locator('.el-table').first();
  const row = tbl.locator('.el-table__body-wrapper tbody tr').first();
  await row.locator('input').nth(0).fill('100.5', { force: true });
  await row.locator('input').nth(1).fill('12.3456', { force: true });
  await page.waitForTimeout(800);
  // 真实 click 确定（可能被 dropdown 挡——先 Escape 收起）
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(600);
  await dlg.locator('.el-dialog__title').first().click().catch(() => {});
  await page.waitForTimeout(800);
  const okBtn = page.locator('.el-dialog:visible .el-dialog__footer button').filter({ hasText: /确\s*定/ }).first();
  await okBtn.click({ timeout: 12000 }).catch(async e => {
    console.log('真实 click 失败（被挡）→再试 dispatchEvent');
    await okBtn.evaluate(el => el.click()).catch(() => {});
  });
  await page.waitForTimeout(5000);
  console.log('请求=', JSON.stringify(reqs.filter(r => !/getPageList|getMarks/.test(r.url)).slice(-2)));
  await page.close(); await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
