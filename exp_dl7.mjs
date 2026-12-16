import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
// 监听 getFileUrl response
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){ body='non-json'; } } });
const ok=await f.evaluate(()=>{
  const spans=Array.from(document.querySelectorAll('span')).filter(x=>x.innerText.trim()==='下载');
  if(spans[0]){ (spans[0].closest('button')||spans[0]).click(); return true; }
  return false;
});
await f.waitForTimeout(4000);
console.log('getFileUrl resp:', JSON.stringify(body).slice(0,600));
await b.close();
