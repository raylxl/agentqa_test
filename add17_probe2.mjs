import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'包装服务费');
// 选中 邮政5号泡沫箱 后看 类型 列
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const sels=Array.from(d.querySelectorAll('.el-select')).filter(vis);
  const s=sels[sels.length-1];
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).find(e=>e.innerText.includes('邮政5号泡沫箱'));
  if(o) o.click();
});
await qf.waitForTimeout(700);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('tbody tr')).filter(vis).map(tr=>tr.innerText.replace(/\n/g,' | ').slice(0,160));
  return {trs, txt:d.innerText.replace(/\n/g,' | ').slice(0,600)};
});
console.log(JSON.stringify(r,null,1));
await closeDlgs(qf);
await b.close();
