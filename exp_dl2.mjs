import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway')||u.includes('file')||u.includes('download')||u.includes('export')) reqs.push(r.method()+' '+u.slice(-90)); });
const ok=await f.evaluate(()=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row')).filter(x=>x.innerText.includes('操作分拣费20261216094637491'));
  if(!rows.length) return 'no row';
  const span=Array.from(rows[0].querySelectorAll('span')).find(x=>x.innerText.trim()==='下载');
  if(span){ span.click(); return 'clicked'; }
  return 'no span';
});
console.log('click:', ok);
await f.waitForTimeout(2500);
console.log('reqs:', JSON.stringify(reqs.slice(0,10),null,1));
const msgs=await f.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await b.close();
