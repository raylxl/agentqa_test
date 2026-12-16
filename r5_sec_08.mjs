// 成都直营仓视角：查 CSF097548 → 详情 → 修改记录 → 导出确认
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteCode"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value='CSF097548'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } });
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
console.log('total:', await qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||''));
// 点详情
const r = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); if(!tr) return 'no tr'; const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='详情'); if(btn){ btn.click(); return 'clicked'; } return 'no detail'; });
await qf.waitForTimeout(1800);
const d = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); if(!ds.length) return 'no dlg'; const dl=ds.pop(); return {title:(dl.querySelector('.el-dialog__header')?.innerText||'').trim(), txt: dl.innerText.replace(/\n/g,' | ').slice(0,300), inputs: dl.querySelectorAll('input').length}; });
console.log('detail:', JSON.stringify(d).slice(0,600));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(500);
// 点更多 -> 修改记录
const m = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='更多'); if(btn){ btn.click(); return 'clicked'; } return 'no more'; });
await qf.waitForTimeout(1000);
const menu = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const items=Array.from(document.querySelectorAll('.el-dropdown-menu__item, .el-dropdown-menu li')).filter(v).map(x=>x.innerText.trim()); if(items.length){ const t=Array.from(document.querySelectorAll('.el-dropdown-menu__item, .el-dropdown-menu li')).filter(v).find(x=>x.innerText.trim().includes('修改记录')); if(t) t.click(); } return items; });
await qf.waitForTimeout(1500);
const md = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); if(!ds.length) return 'no dlg'; const dl=ds.pop(); return {title:(dl.querySelector('.el-dialog__header')?.innerText||'').trim(), txt: dl.innerText.replace(/\n/g,' | ').slice(0,200)}; });
console.log('modifyrec:', JSON.stringify(md).slice(0,300));
await b.close();
