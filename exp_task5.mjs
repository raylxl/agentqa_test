import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const tbs=Array.from(document.querySelectorAll('table')).filter(vis);
  return tbs.map(t=>({cls:t.className, txt:t.innerText.replace(/\n/g,' | ').slice(0,200), rows:t.querySelectorAll('tbody tr').length}));
});
console.log(JSON.stringify(r,null,1).slice(0,1500));
await b.close();
