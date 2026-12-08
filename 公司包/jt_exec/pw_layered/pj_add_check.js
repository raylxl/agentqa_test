/**
 * pj_add_check.js — R3 手工通道：9334 实例验新增弹窗链（ADD-03/04 补证）
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 20; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) {
      if (fr.url().includes('basePrice1')) {
        const n = await fr.locator('button:has-text("新增")').count().catch(() => 0);
        if (n) { f = fr; break; }
      }
    }
    if (f) break;
  }
  if (!f) { console.log('新增按钮不可见（20 轮等待）'); process.exit(0); }
  await f.locator('button:has-text("新增")').first().click();
  await new Promise(r => setTimeout(r, 3000));
  const dlg = f.locator('.el-dialog:visible, .el-drawer:visible, [class*=dialog]:visible').first();
  const scope = (await dlg.count()) ? dlg : f;
  const items = await scope.locator('.el-form-item__label').allInnerTexts().catch(() => []);
  console.log('弹窗表单项:', items.slice(0, 24).join('｜'));
  const small = await scope.locator('.el-form-item:has-text("单件小票")').count().catch(() => 0);
  console.log('弹窗含单件小票控件:', small);
  const sel = scope.locator('.el-form-item:has-text("单件小票") .el-select').first();
  if (await sel.count()) {
    await sel.click();
    await new Promise(r => setTimeout(r, 1000));
    const opts = await f.locator('.el-select-dropdown:visible .el-select-dropdown__item').allInnerTexts().catch(() => []);
    console.log('候选集:', JSON.stringify(opts));
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
