import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const reqs=[];
p.on('request', r=>{ reqs.push(r.method()+' '+r.url().slice(0,120)); });
const ok=await f.evaluate(()=>{
  const spans=Array.from(document.querySelectorAll('span')).filter(x=>x.innerText.trim()==='下载');
  if(spans[0]){ const btn=spans[0].closest('button')||spans[0]; btn.click(); return true; }
  return false;
});
console.log('click:', ok);
await f.waitForTimeout(3000);
console.log('reqs:', JSON.stringify(reqs.filter(u=>u.includes('gateway')||u.includes('file')||u.includes('download')||u.includes('export')).slice(0,10),null,1));
const msgs=await f.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await b.close();
