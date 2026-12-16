import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
for (const name of names) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1200);
  const btn = qf.locator('button', {hasText:'新增'}).first();
  const cnt = await btn.count();
  console.log('TAB', name, '新增按钮:', cnt);
  if (cnt) {
    await btn.click();
    await qf.waitForTimeout(1500);
    const dlg = await qf.evaluate(()=>{
      const d = document.querySelector('.el-dialog__wrapper:not([style*="display: none"]) .el-dialog, .el-dialog');
      if(!d) return null;
      const title = d.querySelector('.el-dialog__title')?.innerText || '';
      const labels = Array.from(d.querySelectorAll('.el-form-item__label')).map(e=>e.innerText.trim()).filter(Boolean);
      return {title, labels};
    });
    console.log('  DIALOG:', JSON.stringify(dlg));
    // 关闭
    const closeBtn = qf.locator('.el-dialog__headerbtn').first();
    if (await closeBtn.count()) await closeBtn.click();
    await qf.waitForTimeout(800);
  }
}
await b.close();
