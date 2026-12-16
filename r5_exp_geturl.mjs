import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
let cap=null;
p.on('response', async r=>{ if(r.url().includes('excelTask/queryPage')){ try{ cap=await r.json(); }catch(e){} } });
const outer = p.frames()[0];
await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); });
await p.waitForTimeout(2500);
const items = cap.result.items;
const it = items.find(x=>x.fileName.includes('订单拦截'));
console.log('target:', it.fileName, 'dataNum', it.dataNum, 'id', it.id);
// 点该行下载按钮：在 el-table-v2 中找同名行
const ok = await outer.evaluate((name)=>{
  // el-table-v2 虚拟表：根据可见文本找到「订单拦截」所在行
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row'));
  const r=rows.find(x=>x.innerText.includes(name));
  if(!r) return 'no row';
  const btn=Array.from(r.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载');
  if(!btn) return 'no btn: '+r.innerText.slice(0,100);
  (btn.closest('button')||btn).click(); return 'ok';
}, it.fileName.slice(0,20));
console.log('click:', ok);
await p.waitForTimeout(3500);
await b.close();
