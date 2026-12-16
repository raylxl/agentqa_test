// 验证：列表当前页 10 条，搜索命中 >10 时导出是否全量（不翻页直接导出）
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const [tab, qname, out] = [process.argv[2], process.argv[3], process.argv[4]];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, tab);
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
// 分页信息 + 当前页行数
const info = await qf.evaluate(async (n)=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=n; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); }
  return 'set';
}, qname);
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const stat = await qf.evaluate(()=>{
  const txt=document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'';
  const rows=document.querySelectorAll('table.el-table__body tbody tr').length;
  const pager=(document.querySelector('.el-pagination')?.innerText||'').replace(/\n/g,'|').slice(0,80);
  const sel=document.querySelector('.el-pagination .el-select__placeholder, .el-pagination .el-select__selected-item')?.innerText||'';
  return {txt, rows, pager, sel};
});
console.log('列表:', JSON.stringify(stat));
// 导出
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(5000);
const outer = p.frames()[0];
let cap=null;
p.on('response', async r=>{ if(r.url().includes('excelTask/queryPage')){ try{ cap=await r.json(); }catch(e){} } });
await outer.waitForTimeout(1500);
let items = cap && cap.result && cap.result.items || [];
if(!items.length){ await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); }); await outer.waitForTimeout(2500); items = cap?.result?.items||[]; }
const newest = items[0];
console.log('最新任务:', newest && newest.fileName, 'dataNum', newest && newest.dataNum, 'status', newest && newest.status);
await outer.evaluate(()=>{ const rows=Array.from(document.querySelectorAll('.el-table-v2__row')); for(const row of rows){ const sp=Array.from(row.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载'); if(sp){ (sp.closest('button')||sp).click(); return; } } });
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){} } });
await outer.waitForTimeout(4500);
const url = body && (body.result||(body.data&&body.data.url));
if(url){ const r=await fetch(url); const buf=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out, buf); console.log('saved', out, buf.length); } else console.log('no url', JSON.stringify(body).slice(0,150));
await b.close();
