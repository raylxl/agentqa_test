import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const el=dlg.querySelector('.modelFormClass[dataindex="customerCode"]');
  if(!el) return 'no el';
  const i=el.querySelector('input');
  if(!i) return 'no input; html='+el.innerHTML.slice(0,200);
  i.focus();
  i.value='Q08151001';
  i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'Q08151001',inputType:'insertText'}));
  i.dispatchEvent(new Event('change',{bubbles:true}));
  return 'ok '+i.value;
});
console.log(r);
await qf.waitForTimeout(2500);
const d = await qf.evaluate(()=>{
  const dd=Array.from(document.querySelectorAll('.el-select-dropdown')).filter(x=>x.offsetWidth);
  return dd.length? dd.map(x=>x.innerText.slice(0,300)):['no dropdown'];
});
console.log(JSON.stringify(d));
await b.close();
