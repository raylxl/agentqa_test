import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const w=dlg.querySelector('.modelFormClass[dataindex="businessWhCode"] .el-select__wrapper');
  if(w) w.click();
});
await qf.waitForTimeout(1200);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,20));
console.log('业务仓OPTS:', JSON.stringify(opts));
await b.close();
