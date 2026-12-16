import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'存储费');
// 填 2 段托盘明细
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inp=d.querySelector('table.el-table__body tbody tr input');
  inp.value='7'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(400);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const ic=d.querySelector('svg.range-action-icon');
  if(ic) ic.dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
// 填第2段单价
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr'));
  const tr=trs[trs.length-1];
  const inps=tr.querySelectorAll('input');
  inps[0].value='15'; inps[0].dispatchEvent(new Event('input',{bubbles:true})); inps[0].dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(500);
const before = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return {ths:Array.from(d.querySelectorAll('table.el-table__header th')).map(e=>e.innerText.trim()), vals:Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>Array.from(tr.querySelectorAll('input')).map(i=>i.value))};
});
console.log('切前(托盘2段):', JSON.stringify(before));

// 切计费维度 → 重量
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('计费维度'));
  const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='重量');
  if(o) o.click();
});
await qf.waitForTimeout(900);
const after = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return {ths:Array.from(d.querySelectorAll('table.el-table__header th')).map(e=>e.innerText.trim()), vals:Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>Array.from(tr.querySelectorAll('input')).map(i=>i.value)), rows:Array.from(d.querySelectorAll('table.el-table__body tbody tr')).length};
});
console.log('切重量后:', JSON.stringify(after));
await closeDlgs(qf);
await b.close();
