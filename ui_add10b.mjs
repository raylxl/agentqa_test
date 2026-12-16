import { connect, qframe } from './ui_lib.mjs';
import { clickTabJS } from './ui_clicktab.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTabJS(qf, '操作/分拣');
await qf.waitForTimeout(1000);
// 点新增
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btns = Array.from(document.querySelectorAll('button')).filter(vis);
  const b = btns.find(x=>x.innerText.trim()==='新增');
  if(b) b.click();
});
await qf.waitForTimeout(2000);
const dlg = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  return d? d.innerText.replace(/\n/g,' | ').slice(0,700): null;
});
console.log('DLG:', dlg);
await b.close();
