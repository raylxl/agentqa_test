// 探测复制弹窗：找行操作「复制」按钮
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// 找第一行操作列按钮
const btns = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0]&&bs[0].querySelector('tbody tr');
  if(!tr) return 'no tr';
  return Array.from(tr.querySelectorAll('button, span')).map(e=>e.innerText.trim()).filter(x=>x).slice(-12);
});
console.log('row ops:', JSON.stringify(btns));
// 点「复制」
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0]&&bs[0].querySelector('tbody tr');
  const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='复制');
  if(btn){ btn.click(); return 'clicked'; }
  return 'no copy btn';
});
console.log('click:', r);
await qf.waitForTimeout(2000);
const dlg = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(vis);
  if(!ds.length) return 'no dlg';
  const d=ds[0];
  return {title: (d.querySelector('.el-dialog__header')?.innerText||'').slice(0,80), text: d.innerText.replace(/\n/g,' | ').slice(0,600)};
});
console.log(JSON.stringify(dlg));
await b.close();
