// 列出分拣页签所有 未审核 记录（按审核状态过滤）(取第1页10条)
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, '操作/分拣');
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
// 用 审核状态 下拉：未审核
const selr = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const el=document.querySelector('.ztocc-search-div [dataindex="auditStatus"]'); if(!el) return 'no-col'; const i=el.querySelector('input'); if(!i) return 'no-input'; i.click(); return 'clicked'; });
await qf.waitForTimeout(800);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
console.log('selr:', selr, 'opts:', JSON.stringify(opts));
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='未审核'); if(it) it.click(); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const out = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())) : []; return {total:(document.body.innerText.match(/共\s*(\d+)\s*条/)||[])[0]||'', rows}; });
console.log('未审核 total:', out.total);
for(const r of out.rows) console.log(JSON.stringify([r[2],r[3],r[5],r[6],r[13],r[17]]));
await b.close();
