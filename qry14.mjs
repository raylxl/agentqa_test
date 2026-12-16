import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'拦截费');
const t = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const trs=bs.length?Array.from(bs[0].querySelectorAll('tbody tr')):[];
  return {n:trs.length, first:trs[0]?trs[0].innerText.replace(/\n/g,' | ').slice(0,200):'', total:(document.body.innerText.match(/共\s*\d+\s*条/)||[])[0]};
});
console.log(JSON.stringify(t));
// 点首行更多
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0].querySelector('tbody tr');
  if(!tr) return 'no row';
  const cells=Array.from(tr.querySelectorAll('td'));
  const ops=cells[cells.length-1];
  const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='更多');
  if(btn) btn.click();
  return 'clicked';
});
console.log('more:', r);
await qf.waitForTimeout(700);
const menu=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
console.log('menu:', JSON.stringify(menu));
await closeDlgs(qf);
await b.close();
