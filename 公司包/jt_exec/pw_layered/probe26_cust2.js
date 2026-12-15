const { chromium } = require('playwright');
const GW='http://gateway-ll.test.ztoeco.com';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const token=await page.evaluate(()=>localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
// 点开新增弹框，看客户下拉内的实际选项文本
const f0=()=>page.frames()[0];
try{
  await f0().locator('button:has-text("新增")').first().click({timeout:12000});
  await sleep(3000);
  const sel=f0().locator('.el-dialog .el-select').nth(3);
  await sel.click({timeout:8000});
  await sleep(2000);
  // dump 弹框里所有 select 的 label 和 dropdown 选项
  const info=await f0().evaluate(()=>{
    const dlg=document.querySelector('.el-dialog');
    const sels=Array.from(dlg.querySelectorAll('.el-select')).map(s=>({
      text: s.textContent.trim().replace(/\s+/g,' ').slice(0,40)
    }));
    const pops=Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p=>p.offsetHeight>0)
      .map(p=>({items:Array.from(p.querySelectorAll('.el-select-dropdown__item')).slice(0,30).map(i=>i.textContent.trim())}));
    return {sels, pops};
  });
  console.log(JSON.stringify(info,null,1).slice(0,3000));
}catch(e){ console.log('err',e.message); }
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
