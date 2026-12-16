import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
console.log('mainframe url:', f.url().slice(0,80));
const r=await f.evaluate(()=>{
  const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='导出任务');
  if(t){ t.click(); return true; }
  return false;
});
console.log('click 导出任务:', r);
await f.waitForTimeout(1500);
const info=await f.evaluate(()=>({tabs:Array.from(document.querySelectorAll('.el-tabs__item')).map(e=>e.innerText.trim()), active:document.querySelector('.el-tabs__item.is-active')?.innerText.trim()}));
console.log(JSON.stringify(info));
await b.close();
