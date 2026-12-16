// 审核通过：当前页签按 quoteName 查询 → 勾选全部行 → 点 审核通过 → 确认
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const [tab, qn] = [process.argv[2], process.argv[3]];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, tab);
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
await qf.evaluate((n)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=n; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, qn);
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
// 勾选表头 checkbox（全选当前页）
const chk = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const th=document.querySelector('table.el-table__header th'); const cbs=Array.from(document.querySelectorAll('table.el-table__body .el-checkbox__original, table.el-table__body input[type=checkbox]')).filter(v); const hc=document.querySelector('table.el-table__header .el-checkbox__original, table.el-table__header input[type=checkbox]'); if(hc){ hc.click(); return 'header-clicked'; } return 'nohdr'; });
await qf.waitForTimeout(800);
const n = await qf.evaluate(()=>document.querySelectorAll('table.el-table__body tbody tr').length);
const sel = await qf.evaluate(()=>document.querySelectorAll('.el-table__body .el-checkbox.is-checked').length);
console.log('rows', n, 'checked', sel, 'chk:', chk);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='审核通过'); if(btn) btn.click(); });
await qf.waitForTimeout(1500);
const st = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); return {box:Array.from(document.querySelectorAll('.el-message-box')).filter(v).map(x=>x.innerText.replace(/\n/g,'|').slice(0,200)), msgs:Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.slice(0,100))}; });
console.log(JSON.stringify(st));
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const box=Array.from(document.querySelectorAll('.el-message-box')).filter(v).pop(); if(box){ const btn=Array.from(box.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定'||x.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(2500);
console.log('after:', JSON.stringify(await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.replace(/\n/g,' ').slice(0,120)))));
await b.close();
