import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
for (const n of names){
  await clickTabJS(qf,n);
  await closeDlgs(qf);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="costCode"]')).filter(vis)[0];
    const w = col ? (col.querySelector('.el-select__wrapper')||col.querySelector('.el-select')) : null;
    if(w) w.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  });
  await qf.waitForTimeout(900);
  const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
  console.log('TAB', n, 'QUERY_COST', JSON.stringify(opts));
  // click elsewhere to close dropdown
  await qf.evaluate(()=>{ const d=document.querySelector('.el-tabs__header'); if(d) d.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); });
  await qf.waitForTimeout(400);
}
await b.close();
