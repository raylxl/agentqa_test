const { chromium } = require('playwright');
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const info=await page.evaluate(()=>{
  return Array.from(document.querySelectorAll('.el-overlay')).map(o=>({
    cls:o.className,
    vis: o.offsetHeight>0,
    html: o.innerHTML.slice(0,180).replace(/\s+/g,' ')
  }));
});
console.log(JSON.stringify(info,null,1).slice(0,2000));
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
