import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'存储费');
// 直接切 重量
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('计费维度'));
  const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='重量');
  if(o) o.click();
});
await qf.waitForTimeout(800);
// 填重量档 1段: 结束重量100, 单价0.08, 最低2
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inps=Array.from(d.querySelectorAll('table.el-table__body tbody tr input'));
  const vals=['100','0.08','2'];
  inps.slice(0,3).forEach((inp,i)=>{ inp.value=vals[i]; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); });
});
await qf.waitForTimeout(500);
// 切回托盘
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('计费维度'));
  const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='托盘');
  if(o) o.click();
});
await qf.waitForTimeout(800);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return {ths:Array.from(d.querySelectorAll('table.el-table__header th')).map(e=>e.innerText.trim()), vals:Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>Array.from(tr.querySelectorAll('input')).map(i=>i.value))};
});
console.log('切回托盘:', JSON.stringify(r));
await closeDlgs(qf);
await b.close();
