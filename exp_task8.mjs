import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
// 点击 导出任务 页签
await f.evaluate(()=>{
  const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='导出任务');
  if(t) t.click();
});
await f.waitForTimeout(2500);
const rows=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const trs=Array.from(document.querySelectorAll('tr')).filter(tr=>vis(tr)&&tr.innerText.includes('操作分拣费'));
  return trs.slice(0,3).map(tr=>tr.innerText.replace(/\n/g,' | ').slice(0,200));
});
console.log('rows:', JSON.stringify(rows,null,1));
await b.close();
