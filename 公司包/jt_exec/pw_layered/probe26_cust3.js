const { chromium } = require('playwright');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
// 关掉弹框
await page.evaluate(()=>{
  document.querySelectorAll('.el-overlay').forEach(o=>{ const btn=Array.from(o.querySelectorAll('button')).find(x=>x.textContent.trim()==='取消'); if(btn) btn.click(); });
}).catch(()=>{});
await sleep(1500);
const left=await page.evaluate(()=>document.querySelectorAll('.el-overlay').length);
console.log('overlays left:',left);
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
