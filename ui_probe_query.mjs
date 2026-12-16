import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '操作/分拣');
await qf.waitForTimeout(1500);
const ins = await qf.evaluate(()=>Array.from(document.querySelectorAll('input.el-input__inner[placeholder="请输入"]')).map((e,i)=>({i, ph:e.placeholder, val:e.value, vis:!!(e.offsetWidth||e.offsetHeight)})));
console.log(JSON.stringify(ins));
// 试查一个不存在的编码
const cand = qf.locator('input.el-input__inner[placeholder="请输入"]');
await cand.nth(0).fill('NOPE-XYZ');
await qf.locator('button', {hasText:'查询'}).first().click();
await qf.waitForTimeout(2000);
const rows = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const t = Array.from(document.querySelectorAll('table.el-table__body')).find(vis);
  return {n: t? t.querySelectorAll('tbody tr').length:0, txt: t? t.innerText.slice(0,60): '', empty: document.querySelectorAll('.el-table__empty-block').length};
});
console.log('QUERY NOPE:', JSON.stringify(rows));
await b.close();
