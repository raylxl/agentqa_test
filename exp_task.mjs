import { biz, closeDlgs } from './biz_ui.mjs';
const {b,p,qf} = await biz();
// 点导出任务页签
const r = await qf.evaluate(()=>{
  const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='导出任务');
  if(t) t.click();
  return !!t;
});
console.log('click 导出任务:', r);
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const rows=bs.length?Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').slice(0,250)):[];
  return {rows:rows.slice(0,5), n:rows.length, txt: document.body.innerText.replace(/\n/g,' | ').slice(0,300)};
});
console.log(JSON.stringify(info,null,1).slice(0,2000));
await b.close();
