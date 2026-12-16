import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
// 填第1段 结束重量 = 10
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tr=d.querySelector('table.el-table__body tbody tr');
  const inp=tr.querySelector('input');
  inp.value='10'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(500);
// 点加号图标
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const ic=d.querySelector('svg.range-action-icon');
  if(ic) ic.dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(800);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>({
    label: (td.querySelector('.range-start-label')?.innerText||'').trim(),
    val: td.querySelector('input')?.value||'',
    dis: td.querySelector('input')?.disabled
  })));
});
console.log(JSON.stringify(r,null,1));
await closeDlgs(qf);
await b.close();
