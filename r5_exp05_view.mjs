// EXP-05：当前视角 拦截费页签 按 quoteName=EXP05- 查询 → 打印该视角的全部可见行
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const tab = process.argv[2] || '拦截费';
const qn = process.argv[3] || 'EXP05-';
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4500); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, tab);
await qf.waitForTimeout(1800);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
if(qn){
  await qf.evaluate((val)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=val; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, qn);
  await qf.waitForTimeout(500);
}
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2800);
const out = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())) : []; return {total:(document.body.innerText.match(/共\s*(\d+)\s*条/)||[])[0]||'', empty: document.body.innerText.includes('暂无数据'), n:rows.length, rows}; });
console.log('TOTAL:', out.total, '| empty:', out.empty, '| pageRows:', out.n);
for(const r of out.rows) console.log(JSON.stringify(r.slice(1,12)));
await b.close();
