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
// 先读订单类型当前值
const read = async ()=>await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const items=Array.from(dlg.querySelectorAll('.el-form-item'));
  const out={};
  for(const it of items){
    const lb=(it.querySelector('.el-form-item__label')?.innerText||'').trim();
    out[lb]=(it.querySelector('.el-form-item__content')?.innerText||'').replace(/\n/g,' ').trim().slice(0,50);
  }
  return out;
});
console.log('初始:', JSON.stringify(await read()));
// 点开费用名称下拉
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const items=Array.from(dlg.querySelectorAll('.el-form-item'));
  const it=items.find(x=>(x.querySelector('.el-form-item__label')?.innerText||'').trim()==='费用名称');
  const w=it.querySelector('.el-select__wrapper'); if(w) w.click();
});
await qf.waitForTimeout(1200);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
console.log('费用名称OPTS:', JSON.stringify(opts));
// 选卸车费
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='卸车费'); if(it) it.click(); });
await qf.waitForTimeout(1200);
console.log('选卸车费后:', JSON.stringify(await read()));
// 看订单类型下拉选项
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const items=Array.from(dlg.querySelectorAll('.el-form-item'));
  const it=items.find(x=>(x.querySelector('.el-form-item__label')?.innerText||'').trim()==='订单类型');
  const w=it.querySelector('.el-select__wrapper'); if(w) w.click();
});
await qf.waitForTimeout(1200);
const opts2 = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>({t:x.innerText.trim(), dis:x.className.includes('is-disabled')})));
console.log('订单类型OPTS:', JSON.stringify(opts2));
await b.close();
