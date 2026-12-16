import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
// 顶部页签顺序
await qf.waitForTimeout(500);
const tabOrder = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-tabs__item')).map(e=>e.innerText.trim()));
console.log('TAB_ORDER:', JSON.stringify(tabOrder));
const expect = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
console.log('ORDER_MATCH(5页签):', JSON.stringify(tabOrder.slice(1)) === JSON.stringify(expect));
for (const name of names) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1500);
  const r = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const hdr = vis(document.querySelector('table.el-table__header'));
    const body = vis(document.querySelector('table.el-table__body'));
    const rows = document.querySelectorAll('table.el-table__body tbody tr').length;
    const empty = document.querySelectorAll('.el-table__empty-block').length;
    return {hdr, body, rows, empty};
  });
  console.log('TAB', name, JSON.stringify(r));
}
await b.close();
