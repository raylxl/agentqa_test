import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
// 获取第一个下载按钮所在行相对位置（通过 bounding rect 与行 y 对应）
const pos=await f.evaluate(()=>{
  const spans=Array.from(document.querySelectorAll('span')).filter(x=>x.innerText.trim()==='下载');
  return spans.slice(0,3).map(s=>{const r=s.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height};});
});
console.log('download positions:', JSON.stringify(pos));
const rows=await f.evaluate(()=>Array.from(document.querySelectorAll('.el-table-v2__row')).slice(0,3).map(x=>{const r=x.getBoundingClientRect(); return {y:r.y, txt:x.innerText.replace(/\n/g,' | ').slice(0,60)};}));
console.log('row positions:', JSON.stringify(rows));
await b.close();
