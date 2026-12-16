// EDIT-11：包装服务费页签复制审核通过记录 -> 改名+改区间保存 -> 再编辑新记录改名 -> 核对原记录未变
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const quoteCode = process.argv[2] || 'PSF000783';
const srcTab = '包装服务费';
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
let qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const clean = async ()=>{ await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); }); await qf.waitForTimeout(300); };
const query = async (code)=>{
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
  await qf.waitForTimeout(600);
  await qf.evaluate((qc)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteCode"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=qc; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, code);
  await qf.waitForTimeout(500);
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
  await qf.waitForTimeout(2500);
  return await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); if(!bs.length) return 'no table'; return Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).slice(1)); });
};
await clean();
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, srcTab);
await qf.waitForTimeout(1500);
const before = await query(quoteCode);
console.log('BEFORE:', JSON.stringify(before[0]));
// 点复制
const c = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0].querySelector('tbody tr'); const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='复制'); if(btn){ btn.click(); return 'clicked'; } return 'nocopy'; });
console.log('copy click:', c);
await qf.waitForTimeout(2000);
await qf.evaluate((nm)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const inp=d.querySelector('[dataindex="quoteName"] input'); if(inp){ inp.value=nm; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); } }, 'EDIT-复制源-03-副本');
await qf.waitForTimeout(200);
const dates = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const ins=Array.from(d.querySelectorAll('input')); const sd=ins.find(i=>i.placeholder==='请选择生效日期'), ed=ins.find(i=>i.placeholder==='请选择失效日期'); const out={}; if(sd){ sd.value='2031-06-01'; sd.dispatchEvent(new Event('input',{bubbles:true})); sd.dispatchEvent(new Event('change',{bubbles:true})); out.sd=sd.value; } if(ed){ ed.value='2031-06-30'; ed.dispatchEvent(new Event('input',{bubbles:true})); ed.dispatchEvent(new Event('change',{bubbles:true})); out.ed=ed.value; } return out; });
console.log('dates:', JSON.stringify(dates));
await qf.waitForTimeout(400);
let resp=null;
p.on('response', async r=>{ if(/addOrUpdate/i.test(r.url())){ try{ resp=(await r.text()).slice(0,300); }catch(e){} } });
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); });
await qf.waitForTimeout(3000);
const msg = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); return Array.from(document.querySelectorAll('.el-message, .el-message-box, .el-form-item__error')).filter(v).map(x=>x.innerText.trim()).filter(Boolean).slice(0,3); });
console.log('msg:', JSON.stringify(msg));
console.log('resp:', (resp||'').slice(0,200));
const after = await query('EDIT-复制源-03') ? null : null;
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value='EDIT-复制源-03'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } });
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const newRows = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); return bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).slice(1)) : []; });
console.log('NEW ROWS:', JSON.stringify(newRows));
await b.close();
