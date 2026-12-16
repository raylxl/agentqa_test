import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  if(!d) return 'no dlg';
  const errs=Array.from(d.querySelectorAll('.el-form-item__error, .is-error')).map(e=>e.innerText.replace(/\n/g,' ').trim().slice(0,60));
  return {errs, txt: d.innerText.replace(/\n/g,' | ').slice(0,500), priceMax: Array.from(d.querySelectorAll('input')).map(i=>i.getAttribute('max')).filter(Boolean).slice(0,5)};
});
console.log(JSON.stringify(r,null,1).slice(0,1200));
await b.close();
