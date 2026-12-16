// 按最新任务行序下载：first row = latest task
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const out = process.argv[2] || '/tmp/exp/latest.xlsx';
const outer = p.frames()[0];
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){} } });
// dump rows structure first
const info = await outer.evaluate(()=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row'));
  return rows.slice(0,3).map(r=>({t:r.innerText.replace(/\n/g,'|').slice(0,60), n:r.querySelectorAll('button').length, spans:Array.from(r.querySelectorAll('span')).map(s=>s.innerText.trim()).filter(x=>x).slice(0,12)}));
});
console.log(JSON.stringify(info,null,1).slice(0,1200));
// click first row 下载
const r0 = await outer.evaluate(()=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row'));
  for(const row of rows){ const sp=Array.from(row.querySelectorAll('span')).find(x=>x.innerText.trim()==='下载'); if(sp){ (sp.closest('button')||sp).click(); return 'clicked row0'; } }
  return 'none';
});
console.log(r0);
await outer.waitForTimeout(4000);
const url = body && (body.result||(body.data&&body.data.url));
console.log('body keys:', body?Object.keys(body):null, 'url?', !!url);
if(url){ const r=await fetch(url); const buf=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out, buf); console.log('saved', out, buf.length); }
await b.close();
