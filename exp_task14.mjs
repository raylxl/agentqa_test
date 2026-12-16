import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const dl=Array.from(document.querySelectorAll('*')).filter(e=>e.children.length===0 && e.innerText && e.innerText.trim()==='下载');
  return dl.slice(0,10).map(e=>{
    const cs=getComputedStyle(e);
    const rc=e.getBoundingClientRect();
    return {tag:e.tagName, cls:(e.className||'').slice(0,40), display:cs.display, vis:cs.visibility, w:rc.width, h:rc.height, inV2: !!e.closest('.el-table-v2')};
  });
});
console.log(JSON.stringify(r,null,1).slice(0,1200));
await b.close();
