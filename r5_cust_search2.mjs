import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 弹窗已开
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const w=dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper');
  if(w) w.click();
});
await qf.waitForTimeout(1000);
const info = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const el=dlg.querySelector('.modelFormClass[dataindex="customerCode"]');
  const i=el? el.querySelector('input'):null;
  return {hasEl:!!el, inp: i? {cls:i.className,dis:i.disabled}:null};
});
console.log(JSON.stringify(info));
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const el=dlg.querySelector('.modelFormClass[dataindex="customerCode"]');
  const i=el.querySelector('input');
  if(i){ i.focus(); i.value='Q08151001'; i.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(2000);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,10));
console.log('OPTS:', JSON.stringify(opts));
await b.close();
