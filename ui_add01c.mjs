import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const hdr = document.querySelector('.el-table__header-wrapper thead');
  const ths = hdr ? Array.from(hdr.querySelectorAll('th')).map(e=>e.innerText.trim()).filter(Boolean) : [];
  // 定位第一条数据的报价编码
  const firstRow = document.querySelector('.el-table__body tbody tr');
  const codes = firstRow ? firstRow.innerText.match(/[A-Z]{2,5}\d{6}/g) : null;
  return {ths, codes};
});
console.log('HEADERS:', JSON.stringify(info.ths));
console.log('ROW0 CODES:', JSON.stringify(info.codes));
// 按报价编码 CSF097524 查询
const codeInput = qf.locator('input[placeholder*="报价编码"], input[placeholder*="请输入报价编码"]').first();
const cnt = await codeInput.count();
console.log('codeInput count:', cnt);
if (cnt) {
  await codeInput.fill('CSF097524');
  await qf.locator('button', {hasText:'查询'}).first().click();
  await qf.waitForTimeout(2000);
  const n = await qf.evaluate(()=>{
    const trs = Array.from(document.querySelectorAll('.el-table__body tbody tr'));
    return trs.map(tr=>tr.innerText.replace(/\s+/g,' ').slice(0,100));
  });
  console.log('QUERY RESULT rows:', n.length);
  n.forEach(x=>console.log('  ',x));
}
await b.close();
