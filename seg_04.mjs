import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
// 第1段填 10
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inp=d.querySelector('table.el-table__body tbody tr input');
  inp.value='10'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(400);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const ic=d.querySelector('svg.range-action-icon');
  if(ic) ic.dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
// 第1段结束重量改为 15
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr'));
  const inp=trs[0].querySelector('input');
  inp.value='15'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(700);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>({
    label:(tr.querySelector('.range-start-label')?.innerText||'').trim(),
    vals:Array.from(tr.querySelectorAll('input')).map(i=>i.value)
  }));
});
console.log('第1段改15后:', JSON.stringify(r,null,1));
await closeDlgs(qf);
await b.close();
