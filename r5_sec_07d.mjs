// 成都直营仓视角：导入 是否被拦；导出 是否可用
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// 导入
const r = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入'); if(!b) return 'no-btn'; if(b.disabled||b.classList.contains('is-disabled')) return 'disabled'; b.click(); return 'clicked'; });
await qf.waitForTimeout(1800);
const imp = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); const msgs=Array.from(document.querySelectorAll('.el-message, .el-message-box')).filter(v).map(x=>x.innerText.trim().replace(/\n/g,' | ').slice(0,150)); return {dlg: ds.length, msgs}; });
console.log('导入:', r, JSON.stringify(imp).slice(0,300));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(500);
// 导出
const r2 = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(!b) return 'no-btn'; if(b.disabled||b.classList.contains('is-disabled')) return 'disabled'; b.click(); return 'clicked'; });
await qf.waitForTimeout(1500);
const exp = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; return x? x.innerText.replace(/\n/g,' | ').slice(0,150):'no msgbox'; });
console.log('导出:', r2, exp);
await b.close();
