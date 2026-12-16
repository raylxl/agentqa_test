import { connect, qframe } from './ui_lib.mjs';
import { clickTabJS } from './ui_clicktab.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTabJS(qf, '操作/分拣');
await qf.waitForTimeout(1500);
// 找第一行的 复制 按钮
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const body = Array.from(document.querySelectorAll('table.el-table__body')).find(vis);
  if(!body) return null;
  const tr = body.querySelector('tbody tr');
  if(!tr) return null;
  const btns = Array.from(tr.querySelectorAll('button, .el-button, .el-link, span')).filter(vis).map(e=>({t:e.innerText.trim().slice(0,10), c:(e.className||'').slice(0,40)}));
  return {rowText: tr.innerText.replace(/\s+/g,' ').slice(0,120), btns};
});
console.log(JSON.stringify(r,null,1).slice(0,1500));
await b.close();
