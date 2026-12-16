import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
await f.waitForTimeout(1000);
const r=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  // 找所有含「文件名称」文本的容器
  const els=Array.from(document.querySelectorAll('*')).filter(e=>e.children.length===0 && e.innerText && e.innerText.trim()==='文件名称');
  const out={};
  if(els[0]){
    let n=els[0];
    for(let i=0;i<8;i++){ n=n.parentElement; if(!n) break; }
    out.html = n? n.outerHTML.slice(0,3000):'';
  }
  // 行内按钮
  out.btns = Array.from(document.querySelectorAll('button')).filter(vis).map(x=>x.innerText.trim()).filter(Boolean).slice(0,30);
  return out;
});
console.log(JSON.stringify(r.btns));
console.log(r.html.slice(0,2500));
await b.close();
