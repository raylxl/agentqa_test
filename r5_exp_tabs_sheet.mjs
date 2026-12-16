import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const [tab, out] = [process.argv[2], process.argv[3]];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, tab);
await qf.waitForTimeout(1500);
const tbl = await qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'');
console.log(tab, '列表:', tbl);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(4000);
const outer = p.frames()[0];
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){} } });
await outer.evaluate(()=>{ const spans=Array.from(document.querySelectorAll('span')).filter(x=>x.innerText.trim()==='下载'); if(spans[0]){ (spans[0].closest('button')||spans[0]).click(); } });
await outer.waitForTimeout(3500);
const url = body && (body.result||(body.data&&body.data.url));
if(url){ const r=await fetch(url); fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); console.log('saved', out, fs.statSync(out).size); }
await b.close();
