const { chromium } = require('playwright');
const GW='http://gateway-ll.test.ztoeco.com';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const token=await page.evaluate(()=>localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
const call=async(p,body)=>{ return await page.evaluate(async({u,bb,tt})=>{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json',Authorization:tt,authtoken:tt,PlatformCode:'ZTOCC_PLATFORM_001','client-Type':'pc'},body:JSON.stringify(bb)});return await r.text();},{u:GW+p,bb:body,tt:token}); };
// 找客户下拉请求：开弹框→点客户select→抓网络
const reqs=[];
page.on('request',r=>{const u=r.url(); if(/crm|customer|contract|partner|client/i.test(u)) reqs.push(r.method()+' '+u+' :: '+(r.postData()||'').slice(0,150));});
const f0=()=>page.frames()[0];
try{
  await f0().locator('button:has-text("新增")').first().click({timeout:15000});
  await sleep(3500);
  await f0().locator('.el-dialog .el-select').nth(3).click({timeout:8000});
  await sleep(2500);
  // dump dropdown items
  const opts=await f0().evaluate(()=>{
    const pops=Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p=>p.offsetHeight>0);
    return pops.map(p=>Array.from(p.querySelectorAll('.el-select-dropdown__item')).slice(0,20).map(i=>i.textContent.trim()));
  });
  console.log('cust opts:', JSON.stringify(opts).slice(0,800));
}catch(e){ console.log('ui err:', e.message.slice(0,100)); }
console.log('--- reqs ---'); console.log(reqs.slice(0,15).join('\n'));
// 关弹框
await page.keyboard.press('Escape').catch(()=>{});
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
