import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  // 所有 span 文本为 下载 的，列出其父链、所在行
  const spans=Array.from(document.querySelectorAll('span')).filter(x=>x.innerText.trim()==='下载');
  return spans.map(s=>{
    const row=s.closest('.el-table-v2__row');
    return {rowTxt: row? row.innerText.replace(/\n/g,' ').slice(0,80):null, parentCls: s.parentElement?.className.slice(0,40)};
  }).slice(0,8);
});
console.log(JSON.stringify(r,null,1).slice(0,1200));
await b.close();
