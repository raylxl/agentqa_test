// EDIT-09：对审核通过记录 CSF097337 复制 -> 改报价名称与生效区间 -> 保存 -> 查新编码
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const quoteCode = process.argv[2] || 'CSF097337';
const newName = process.argv[3] || 'EDIT-复制源-01-副本A';
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='重置'); if(btn) btn.click(); });
await qf.waitForTimeout(600);
await qf.evaluate((qc)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="quoteCode"]')).filter(v)[0]; const i=col.querySelector('input'); if(i){ i.value=qc; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); } }, quoteCode);
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
// 点复制
const c = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0].querySelector('tbody tr'); const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='复制'); if(btn){ btn.click(); return 'clicked'; } return 'nocopy'; });
console.log('copy click:', c);
await qf.waitForTimeout(2000);
// 改报价名称 + 生效日期/失效日期
await qf.evaluate((nm)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const inp=d.querySelector('[dataindex="quoteName"] input'); if(inp){ inp.value=nm; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); } }, newName);
await qf.waitForTimeout(300);
// 设置生效日期 2027-04-01 / 失效日期 2027-04-30（通过日期输入框）
const setDate = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const ins=Array.from(d.querySelectorAll('input')).filter(i=>/^\d{4}-\d{2}-\d{2}$/.test(i.value)||/日期/.test(i.placeholder));
  return ins.map(i=>({ph:i.placeholder, v:i.value}));
});
console.log('date inputs:', JSON.stringify(setDate));
await b.close();
