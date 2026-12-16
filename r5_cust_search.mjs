import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
// 点开客户下拉，输入搜索
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const c=dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper');
  if(c) c.click();
});
await qf.waitForTimeout(1000);
const inp = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const i=dlg.querySelector('.modelFormClass[dataindex="customerCode"] input');
  return i? {cls:i.className, dis:i.disabled, ro:i.readOnly} : null;
});
console.log('客户输入:', JSON.stringify(inp));
// 输入 Q08151001
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const i=dlg.querySelector('.modelFormClass[dataindex="customerCode"] input');
  if(i){ i.value='Q08151001'; i.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(1800);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,10));
console.log('OPTS:', JSON.stringify(opts));
await b.close();
