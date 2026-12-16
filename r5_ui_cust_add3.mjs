import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2400);
// 报价名称
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const i=dlg.querySelector('.modelFormClass[dataindex="quoteName"] input');
  i.value='Q16-客户报价-UI'; i.dispatchEvent(new Event('input',{bubbles:true}));
});
// 费用名称=分拣费
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="costCode"] .el-select__wrapper').click(); });
await qf.waitForTimeout(700);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='分拣费'); if(it) it.click(); });
await qf.waitForTimeout(1100);
// 结算流向=总部收业务仓
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="settFlow"] .el-select__wrapper').click(); });
await qf.waitForTimeout(700);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.includes('总部收业务仓')); if(it) it.click(); });
await qf.waitForTimeout(700);
// 客户=契约自测客户172
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper').click(); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const i=dlg.querySelector('.modelFormClass[dataindex="customerCode"] input');
  i.focus(); i.value='契约';
  i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'契约',inputType:'insertText'}));
});
await qf.waitForTimeout(1800);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.includes('契约自测客户172')); if(it) it.click(); });
await qf.waitForTimeout(1000);
// 特殊属性（可选）跳过; 业务仓=上海仓
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="businessWhCode"] .el-select__wrapper').click(); });
await qf.waitForTimeout(800);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='上海仓'); if(it) it.click(); });
await qf.waitForTimeout(800);
// 生效/失效日期：先点生效日期
const r = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  return dlg.querySelector('.modelFormClass[dataindex="startDate"]')?.innerHTML.slice(0,300);
});
console.log('startDate html:', (r||'').slice(0,300));
await b.close();
