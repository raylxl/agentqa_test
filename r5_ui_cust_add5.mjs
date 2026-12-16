import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 填失效日期 2031-06-30 与价格明细
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const e=dlg.querySelector('[dataindex="endDate"] input');
  e.value='2031-06-30'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(600);
// 价格明细表：填第1行 费用名称/单价/最低收费
const r = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const ths=Array.from(dlg.querySelectorAll('table.el-table__header thead th')).map(x=>x.innerText.trim());
  const rows=Array.from(dlg.querySelectorAll('table.el-table__body tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>({txt:td.innerText.trim().slice(0,20), inp: td.querySelector('input')?true:false})));
  return {ths, rows};
});
console.log(JSON.stringify(r,null,1).slice(0,1500));
await b.close();
