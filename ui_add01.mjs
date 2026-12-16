import { connect, qframe, tabs, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
console.log('URL:', qf.url().slice(0,90));
const t = await tabs(qf);
console.log('TABS:', JSON.stringify(t));
// 依次点击5个页签，看列表是否正常加载
for (const name of t) {
  await clickTab(qf, name);
  const n = await qf.evaluate(()=>{
    const rows = document.querySelectorAll('.el-table__body tbody tr');
    return {rows: rows.length, empty: !!document.querySelector('.el-table__empty-block')};
  });
  console.log('TAB', name, JSON.stringify(n));
}
await b.close();
