import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 重新点开下拉
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const w=dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper');
  if(w) w.click();
});
await qf.waitForTimeout(1200);
const n0 = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).length);
console.log('打开下拉选项数:', n0);
// 用键盘输入
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const el=dlg.querySelector('.modelFormClass[dataindex="customerCode"]');
  const i=el.querySelector('input');
  if(i){ i.focus(); }
});
await qf.waitForTimeout(300);
await qf.keyboard.type('Q08151001', {delay:60});
await qf.waitForTimeout(2000);
const n1 = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,10));
console.log('键盘输入后OPTS:', JSON.stringify(n1));
await b.close();
