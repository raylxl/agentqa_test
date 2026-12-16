import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
// 清空查询条件（点重置）
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
// 点重置
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='重置');
  if(btn) btn.click();
});
await qf.waitForTimeout(800);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='查询');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const hs=Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
  const ths=hs.length? Array.from(hs[0].querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean):[];
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim().slice(0,24))):[];
  // 查询区条件值
  const qvals = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex]')).filter(x=>!!(x.offsetWidth||x.offsetHeight)).slice(0,12).map(x=>x.getAttribute('dataindex')+'='+(x.querySelector('input')?.value||''));
  return {ths, n:rows.length, rows:rows.slice(0,3), qvals, total: document.body.innerText.match(/共\s*\d+\s*条/)?.[0]||''};
});
console.log(JSON.stringify(r,null,1).slice(0,2500));
await b.close();
