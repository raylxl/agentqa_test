const { chromium } = require('playwright');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const pages=ctx.pages().filter(p=>(p.url()||'').includes('platformPrice'));
console.log('pages:',pages.length);
for (const p of pages){
  const n=await p.evaluate(()=>document.querySelectorAll('.el-overlay').length).catch(()=>-1);
  console.log('  ', p.url().slice(-40), 'overlays=', n);
}
// 新开一个干净页
const np=await ctx.newPage();
await np.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice',{waitUntil:'domcontentloaded',timeout:60000});
await sleep(12000);
const n2=await np.evaluate(()=>document.querySelectorAll('.el-overlay').length).catch(()=>-1);
const t2=await np.evaluate(()=>localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
console.log('new page overlays=',n2,'token=',!!t2);
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
