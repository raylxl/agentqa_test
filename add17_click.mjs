import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
  return true;
});
await qf.waitForTimeout(1500);
const r2=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const msgs=Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim());
  const errs=Array.from(document.querySelectorAll('.el-form-item__error')).filter(vis).map(e=>e.innerText.trim());
  return {msgs, errs};
});
console.log(JSON.stringify(r2));
await b.close();
