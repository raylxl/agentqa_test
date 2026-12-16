// 完整导出流程：可选条件 -> 导出 -> 确认 -> 导出任务页 -> 找最新任务行 -> 下载到 out
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const [tab, qname, out] = [process.argv[2], process.argv[3]||'', process.argv[4]||'/tmp/exp/out.xlsx'];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(400);
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, tab);
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
if(qname){
  await qf.evaluate((n)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=n; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, qname);
  await qf.waitForTimeout(500);
}
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2000);
const tbl = await qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'');
console.log('列表总数:', tbl, 'tab:', tab);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(4500);
// 现在在导出任务页：抓 queryPage
const outer = p.frames()[0];
let cap=null;
p.on('response', async r=>{ if(r.url().includes('excelTask/queryPage')){ try{ cap=await r.json(); }catch(e){} } });
await outer.waitForTimeout(2000);
let items = cap && cap.result && cap.result.items || [];
if(!items.length){ // 触发查询
  await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); });
  await outer.waitForTimeout(2500);
  items = cap && cap.result && cap.result.items || [];
}
const newest = items[0];
console.log('最新任务:', newest && newest.fileName, 'dataNum', newest && newest.dataNum, 'status', newest && newest.status, 'gmt', newest && newest.gmtCreate);
// 点该行下载
const click = await outer.evaluate((name)=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row'));
  for(const row of rows){ if(row.innerText.includes(name)){ const sp=Array.from(row.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载'); if(sp){ (sp.closest('button')||sp).click(); return 'clicked'; } } }
  // fallback: 任意行
  for(const row of rows){ const sp=Array.from(row.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载'); if(sp){ (sp.closest('button')||sp).click(); return 'fallback'; } }
  return 'none';
}, newest ? newest.fileName : '__');
console.log('click:', click);
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){} } });
await outer.waitForTimeout(4500);
const url = body && (body.result||(body.data&&body.data.url));
if(url){ const r=await fetch(url); const buf=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out, buf); console.log('saved', out, buf.length); }
else { console.log('no url; body=', JSON.stringify(body).slice(0,200)); }
await b.close();
