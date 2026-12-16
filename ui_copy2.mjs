import { connect, qframe } from './ui_lib.mjs';
import { clickTabJS } from './ui_clicktab.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTabJS(qf, '操作/分拣');
await qf.waitForTimeout(2000);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const tbls = Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const out = tbls.map(t=>{
    const trs = Array.from(t.querySelectorAll('tbody tr'));
    return {n: trs.length, r0: trs[0]? trs[0].innerText.replace(/\s+/g,' ').slice(0,140):'', ops: trs[0]? Array.from(trs[0].querySelectorAll('.el-button, button, .el-link')).filter(vis).map(e=>e.innerText.trim()):[]};
  });
  return out;
});
console.log(JSON.stringify(r,null,1).slice(0,1500));
await b.close();
