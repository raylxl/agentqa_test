// EXP-07 时序：A 条件查询+导出 -> 改条件不查询直接导出 -> 改条件+查询后导出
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
const setQ = async (n)=>{ await qf.evaluate((v1)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=v1; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, n); await qf.waitForTimeout(500); };
const clickQ = async ()=>{ await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); }); await qf.waitForTimeout(2500); };
const total = async ()=> qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'');
const doExport = async (tag, out)=>{
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
  await qf.waitForTimeout(1500);
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
  await qf.waitForTimeout(5000);
  const outer = p.frames()[0];
  let cap=null;
  const h = async r=>{ if(r.url().includes('excelTask/queryPage')){ try{ cap=await r.json(); }catch(e){} } };
  p.on('response', h);
  await outer.waitForTimeout(1500);
  let items = cap?.result?.items||[];
  if(!items.length){ await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); }); await outer.waitForTimeout(2500); items = cap?.result?.items||[]; }
  p.off('response', h);
  const newest = items[0];
  await outer.evaluate(()=>{ const rows=Array.from(document.querySelectorAll('.el-table-v2__row')); for(const row of rows){ const sp=Array.from(row.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载'); if(sp){ (sp.closest('button')||sp).click(); return; } } });
  let body=null;
  const h2 = async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){} } };
  p.on('response', h2);
  await outer.waitForTimeout(4500);
  p.off('response', h2);
  const url = body && (body.result||(body.data&&body.data.url));
  if(url){ const r=await fetch(url); const buf=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out, buf); }
  console.log(tag, 'task:', newest&&newest.fileName, 'dataNum', newest&&newest.dataNum, '->', out, url?fs.statSync(out).size:'NOURL');
  // 回业务页
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(4000);
  return p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
};
let cur = qf;
// 步骤1：A=IMP03-存储 查询 + 导出
await setQ('IMP03-存储'); await clickQ();
console.log('步骤1 列表:', await total());
cur = await doExport('文件1(A)', '/tmp/exp/seq1.xlsx');
await cur.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
// 步骤2：改条件为 Q16-客户报价 不点查询直接导出
await cur.evaluate((v1)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=v1; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, 'Q16-客户报价');
await cur.waitForTimeout(600);
console.log('步骤2 改条件后列表显示:', await cur.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||''));
cur = await doExport('文件2(改条件不查询)', '/tmp/exp/seq2.xlsx');
await cur.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
// 步骤3：点查询后导出
await cur.evaluate((v1)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=v1; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, 'IMP02-包装');
await cur.waitForTimeout(600);
await cur.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await cur.waitForTimeout(2500);
console.log('步骤3 查询后列表:', await cur.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||''));
cur = await doExport('文件3(查询后)', '/tmp/exp/seq3.xlsx');
await b.close();
