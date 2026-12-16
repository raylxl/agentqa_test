// EDIT-11 第二步：编辑新记录 PSF000794 改报价名称 -> 保存 -> 核对原 PSF000783 不变
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='包装服务费'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// 查询 PSF000794
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteCode"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value='PSF000794'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } });
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
// 点编辑
const c = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); if(!tr) return 'no tr'; const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='编辑'); if(btn){ btn.click(); return 'clicked'; } return 'noedit'; });
console.log('edit click:', c);
await qf.waitForTimeout(2000);
const ttl = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); return ds.length? (ds.pop().querySelector('.el-dialog__header')?.innerText.trim()||'') : 'no dlg'; });
console.log('dialog title:', ttl);
// 改报价名称
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const inp=d.querySelector('[dataindex="quoteName"] input'); if(inp){ inp.value='EDIT-复制源-03-副本改'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); } });
await qf.waitForTimeout(400);
let resp=null;
p.on('response', async r=>{ if(/addOrUpdate/i.test(r.url())){ try{ resp=(await r.text()).slice(0,300); }catch(e){} } });
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定'||x.innerText.trim()==='保存'); if(btn) btn.click(); });
await qf.waitForTimeout(3000);
const msg = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); return Array.from(document.querySelectorAll('.el-message, .el-message-box, .el-form-item__error')).filter(v).map(x=>x.innerText.trim()).filter(Boolean).slice(0,3); });
console.log('msg:', JSON.stringify(msg));
console.log('resp:', (resp||'').slice(0,200));
// 查询核对
const rows = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
  return bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).slice(1,16)) : [];
});
console.log('after edit 794:', JSON.stringify(rows));
await b.close();
