import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  // 找到含文件名文本的最近的行容器
  const all=Array.from(document.querySelectorAll('*')).filter(e=>e.children.length===0 && e.innerText && e.innerText.includes('操作分拣费20261216094637491'));
  if(!all.length) return {found:false};
  let n=all[0];
  for(let i=0;i<6;i++){ if(n.parentElement) n=n.parentElement; }
  const btns=Array.from(n.querySelectorAll('button')).map(x=>x.innerText.trim());
  // 检查可见性 与 computed
  const cs=window.getComputedStyle(n);
  return {found:true, tag:n.tagName, cls:n.className, btns, display:cs.display, vis:cs.visibility, h: n.getBoundingClientRect().height};
});
console.log(JSON.stringify(r,null,1));
await b.close();
