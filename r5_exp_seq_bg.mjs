// 详细时序：A 查询导出 -> 改 B 不查询导出(看请求与txt) -> 查询后导出
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='存储费'); if(it) it.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
const setQ=async(n)=>{ await qf.evaluate((v1)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=v1; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, n); await qf.waitForTimeout(400); };
const q = async ()=>{ await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); }); await qf.waitForTimeout(2500); };
const dump = async(tag)=>console.log(tag, await qf.evaluate(()=>{ const t=document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||''; const names=Array.from(document.querySelectorAll('table.el-table__body tbody tr')).slice(0,5).map(tr=>tr.innerText.replace(/\s+/g,'|').slice(0,60)); return t+' | '+names.join(' // '); }));
// A: IMP03-存储 查询
await setQ('IMP03-存储'); await q(); await dump('A 查询后');
// 改条件为 IMP02-包装（不点查询），看列表是否变
await setQ('IMP02-包装'); await dump('改条件(未查询)');
await b.close();
