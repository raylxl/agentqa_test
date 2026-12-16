import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'装卸/出入库');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2200);
for(const nm of ['装车费','卸车费','入库费','出库费']){
  await qf.evaluate((n)=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
    const c=dlg.querySelector('.modelFormClass[dataindex="costCode"] .el-select__wrapper'); if(c) c.click();
    const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===n);
    if(it) it.click();
  }, nm);
  await qf.waitForTimeout(1300);
  const st = await qf.evaluate(()=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
    const ot=dlg.querySelector('.modelFormClass[dataindex="orderType"]');
    const w=ot? ot.querySelector('.el-select__wrapper'):null;
    const disEl=ot? ot.querySelector('.is-disabled, .el-select__wrapper.is-disabled'):null;
    return {ot: (ot?.innerText||'').replace(/\n/g,' ').trim().slice(0,30), wDis: w? w.className.includes('is-disabled'):null, otCls: ot? ot.className.slice(0,60):''};
  });
  console.log(nm, JSON.stringify(st));
}
await b.close();
