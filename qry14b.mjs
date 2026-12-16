import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'拦截费');
// 取首行报价编码
const code = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0].querySelector('tbody tr');
  const cells=Array.from(tr.querySelectorAll('td'));
  return cells.map(c=>c.innerText.replace(/\n/g,' ').trim()).filter(Boolean)[1]||'';
});
console.log('首行编码:', code);
// 点更多->修改记录
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0].querySelector('tbody tr');
  const cells=Array.from(tr.querySelectorAll('td'));
  const ops=cells[cells.length-1];
  const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='更多');
  if(btn) btn.click();
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='修改记录');
  if(it) it.click();
});
await qf.waitForTimeout(1500);
const dlg = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(vis);
  return ds.map(d=>({title:(d.querySelector('.el-dialog__title')?.innerText||'').trim(), txt:d.innerText.replace(/\n/g,' | ').slice(0,300)}));
});
console.log(JSON.stringify(dlg,null,1).slice(0,800));
await closeDlgs(qf);
await b.close();
