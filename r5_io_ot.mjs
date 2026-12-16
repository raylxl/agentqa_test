import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'装卸/出入库');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
// 选费用名称：卸车费
const r = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const items=Array.from(d.querySelectorAll('.el-form-item'));
  return items.map(it=>({label:(it.querySelector('.el-form-item__label')?.innerText||'').trim(), txt:(it.querySelector('.el-form-item__content')?.innerText||'').replace(/\n/g,' ').slice(0,60)}));
});
console.log(JSON.stringify(r,null,1).slice(0,2000));
await b.close();
