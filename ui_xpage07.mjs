import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
const all={};
for (const name of names) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1800);
  const r = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const hs = Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
    return hs.map(t=>Array.from(t.querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean));
  });
  all[name] = r[0] || r;
  console.log(name, JSON.stringify(all[name]));
}
// 差异列对比
const base = all['存储费'];
for (const [n,ths] of Object.entries(all)) {
  if (Array.isArray(ths)) console.log(n, '列数', ths.length, '含温层:', ths.includes('温层'), '含订单类型:', ths.includes('订单类型'), '含特殊属性:', ths.includes('特殊属性'));
}
await b.close();
