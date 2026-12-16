// 按客户条件筛选后导出，核对导出只含该客户
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const [tab, cust, out] = [process.argv[2], process.argv[3], process.argv[4]];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, tab);
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
// 远程搜索客户
await qf.evaluate((kw)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.focus(); i.value=kw; i.dispatchEvent(new InputEvent('input',{bubbles:true,data:kw,inputType:'insertText'})); } }, cust);
await qf.waitForTimeout(2000);
const opt = await qf.evaluate((kw)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const its=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(v); const t=its.find(x=>x.innerText.includes(kw)); if(t){ t.click(); return t.innerText.trim(); } return 'no-opt'; }, cust);
console.log('客户选中:', opt);
await qf.waitForTimeout(800);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const tbl = await qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'');
console.log('列表总数:', tbl);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(5000);
const outer = p.frames()[0];
let cap=null;
p.on('response', async r=>{ if(r.url().includes('excelTask/queryPage')){ try{ cap=await r.json(); }catch(e){} } });
await outer.waitForTimeout(1500);
let items = cap?.result?.items||[];
if(!items.length){ await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); }); await outer.waitForTimeout(2500); items = cap?.result?.items||[]; }
const newest = items[0];
console.log('最新任务:', newest && newest.fileName, 'dataNum', newest && newest.dataNum);
await outer.evaluate(()=>{ const rows=Array.from(document.querySelectorAll('.el-table-v2__row')); for(const row of rows){ const sp=Array.from(row.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载'); if(sp){ (sp.closest('button')||sp).click(); return; } } });
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){} } });
await outer.waitForTimeout(4500);
const url = body && (body.result||(body.data&&body.data.url));
if(url){ const r=await fetch(url); const buf=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out, buf); console.log('saved', out, buf.length); } else console.log('no url');
await b.close();
