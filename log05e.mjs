import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
const strip=r=>{const c=r.slice(); if(c[1]==='') c.splice(1,1); return c;};
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','LOG-编辑时序-01');
await clickQuery(qf);
const t=await readTable(qf);
const c=strip(t.rows[0]);
console.log('编辑后 审核状态:', c[t.ths.indexOf('审核状态')], '修改人:', JSON.stringify(c[t.ths.indexOf('修改人')]), '修改时间:', JSON.stringify(c[t.ths.indexOf('修改时间')]));
// 修改记录
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const ops=Array.from(bs[0].querySelector('tbody tr').querySelectorAll('td')).pop();
  const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='更多');
  if(btn) btn.click();
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='修改记录');
  if(it) it.click();
});
await qf.waitForTimeout(2000);
const dlg=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,160));
  return {n:trs.length, rows:trs, empty:d.innerText.includes('暂无数据')};
});
console.log('编辑后修改记录:', JSON.stringify(dlg));
await b.close();
