import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const t = await qf.evaluate(() => Array.from(document.querySelectorAll('.el-tabs__item')).map(e=>e.innerText.trim()));
console.log('ALL TABS:', JSON.stringify(t));
const realTabs = t.filter(x=>!x.includes('仓链云仓'));
console.log('5 TABS:', JSON.stringify(realTabs));
for (const name of realTabs) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1200);
  const info = await qf.evaluate(()=>{
    const body = document.querySelector('.el-table__body-wrapper tbody, .el-table__body tbody');
    const trs = body ? Array.from(body.querySelectorAll('tr')) : [];
    const first = trs[0] ? trs[0].innerText.replace(/\s+/g,' ').slice(0,120) : '';
    return {trs: trs.length, first};
  });
  console.log('TAB', name, JSON.stringify(info));
}
// 页签顺序核对
console.log('ORDER OK:', JSON.stringify(realTabs) === JSON.stringify(['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费']));
await b.close();
