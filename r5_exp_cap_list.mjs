import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const outer = p.frames()[0];
let cap=null;
p.on('response', async r=>{ if(/export.*(Page|List|Task|getPage)/i.test(r.url())||/exportTask|taskPage|getTask/i.test(r.url())){ try{ cap={u:r.url().slice(0,140), b:(await r.text()).slice(0,500)}; }catch(e){} } });
// 点导出任务页签并查询
await outer.evaluate(()=>{ const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='导出任务'); if(t) t.click(); });
await p.waitForTimeout(2500);
await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); });
await p.waitForTimeout(2500);
console.log(cap? JSON.stringify(cap).slice(0,700):'none');
// 列出所有任务请求
const allReq=[];
p.on('request', r=>{ const u=r.url(); if(/export/i.test(u)&&!u.includes('getFileUrl')) allReq.push(u.slice(0,160)); });
await outer.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const t=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(t) t.click(); });
await p.waitForTimeout(2500);
console.log(allReq.join('\n').slice(0,800));
await b.close();
