import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const st = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  if(!dlg) return 'dlg closed';
  const errs=Array.from(dlg.querySelectorAll('.el-form-item__error, .is-error')).map(x=>x.innerText.trim()).filter(Boolean);
  return {errs: errs.slice(0,10), txt: dlg.innerText.replace(/\n+/g,' | ').slice(0,400)};
});
console.log(JSON.stringify(st,null,1).slice(0,1200));
await b.close();
