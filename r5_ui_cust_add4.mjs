import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 填日期：startDate/endDate 是 el-date-editor input
const r = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const inputs=Array.from(dlg.querySelectorAll('input')).map(i=>({ph:i.placeholder, val:i.value, cls:i.className.slice(0,40), di:(i.closest('[dataindex]')||{getAttribute:()=>''}).getAttribute('dataindex')}));
  return inputs;
});
console.log(JSON.stringify(r.slice(0,25),null,1).slice(0,2000));
await b.close();
