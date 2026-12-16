import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
const vis = (el)=> !!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
for (const name of names) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1800);
  const r = await qf.evaluate(()=>{
    const vis = (el)=> !!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const headers = Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
    const bodies = Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const ths = headers.map(t=>Array.from(t.querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean));
    const bodiesInfo = bodies.map(t=>{
      const trs = Array.from(t.querySelectorAll('tbody tr'));
      return {rows: trs.length, r0: trs[0]? trs[0].innerText.replace(/\s+/g,' ').slice(0,120):''};
    });
    return {ths, bodies: bodiesInfo};
  });
  console.log('=== '+name);
  console.log(' THS:', JSON.stringify(r.ths));
  console.log(' BODIES:', JSON.stringify(r.bodies));
}
await b.close();
