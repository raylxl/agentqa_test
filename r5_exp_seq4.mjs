// EXP-07 重做：同页签（存储费）两组非空条件 P≠Q
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
let qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const clean = async ()=>{ await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); }); await qf.waitForTimeout(300); };
const read = async ()=> qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())):[];
  return {total:(document.body.innerText.match(/共\s*(\d+)\s*条/)||[])[0]||'', n:rows.length, names:rows.slice(0,3).map(r=>r[2])};
});
const setQ = async (n)=>{ await qf.evaluate((v1)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteName"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=v1; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, n); await qf.waitForTimeout(400); };
const clickQ = async ()=>{ await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); }); await qf.waitForTimeout(2500); };
const doExport = async (tag,out)=>{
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
  console.log(tag, '| task:', newest&&newest.fileName, 'dataNum', newest&&newest.dataNum, '| saved', url?fs.statSync(out).size:'NOURL');
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(4000);
  qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
  await clean();
};
await clean();
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='存储费'); if(it) it.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
// A = quoteName 'TEST_P5_Q15' (Q=2?) 先看
await setQ('TEST_P5_Q15'); await clickQ();
console.log('A查询后:', JSON.stringify(await read()));
await doExport('文件1(A导出)', '/tmp/exp/seq1.xlsx');
await setQ('TEST_P5_Q16'); await clickQ();
console.log('B查询后:', JSON.stringify(await read()));
await doExport('文件3(B查询后导出)', '/tmp/exp/seq3.xlsx');
// 步骤2/3：当前在B条件生效状态。改条件 C 不查询直接导出
await setQ('TEST_P5_Q17');
console.log('改C未查询:', JSON.stringify(await read()));
await doExport('文件2(C改条件未查询导出)', '/tmp/exp/seq2.xlsx');
await b.close();
