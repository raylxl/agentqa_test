import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const quoteCode = process.argv[2] || 'CSF097549';
const setName = process.argv[3] || '';
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
await qf.evaluate((qc)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteCode"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=qc; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, quoteCode);
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const rowsBefore = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); if(!bs.length) return 'no table'; return Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).slice(1,8)); });
console.log('before rows:', JSON.stringify(rowsBefore).slice(0,400));
const c = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); if(!bs.length) return 'no table'; const tr=bs[0].querySelector('tbody tr'); if(!tr) return 'no tr'; const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='复制'); if(btn){ btn.click(); return 'clicked'; } return 'nocopy'; });
console.log('copy click:', c);
await qf.waitForTimeout(2000);
if(setName){
  await qf.evaluate((nm)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const col=d.querySelector('[dataindex="quoteName"]'); const i=col?col.querySelector('input'):null; if(i){ i.value=nm; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, setName);
  await qf.waitForTimeout(300);
}
let resp=null;
p.on('response', async r=>{ if(/save|add|Add|create|insert/i.test(r.url())){ try{ resp={u:r.url().split('/').slice(-3).join('/'), b:(await r.text()).slice(0,300)}; }catch(e){} } });
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const msg = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); return Array.from(document.querySelectorAll('.el-message, .el-message-box, .el-form-item__error')).filter(v).map(x=>x.innerText.trim()).filter(Boolean).slice(0,5); });
console.log('msg:', JSON.stringify(msg));
console.log('resp:', JSON.stringify(resp).slice(0,500));
const dlgStill = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); return Array.from(document.querySelectorAll('.el-dialog')).filter(v).length; });
console.log('dialog still open:', dlgStill);
await b.close();
