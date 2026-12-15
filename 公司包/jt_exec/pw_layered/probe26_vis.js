const { chromium } = require('playwright');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const info=await page.evaluate(()=>{
  const out=[];
  document.querySelectorAll('.el-overlay').forEach((o,i)=>{
    const r=o.getBoundingClientRect();
    out.push({i, vis: r.height>0 && r.width>0, rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)], cls:o.className.slice(0,60), label: (o.getAttribute('aria-label')||'')});
  });
  return out;
});
console.log(JSON.stringify(info,null,1));
// 试：按ESC关闭
await page.keyboard.press('Escape').catch(()=>{});
await sleep(800);
console.log('after ESC:', await page.evaluate(()=>Array.from(document.querySelectorAll('.el-overlay')).filter(o=>{const r=o.getBoundingClientRect();return r.height>0&&r.width>0}).length));
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
