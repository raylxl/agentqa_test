const { chromium } = require('playwright');
const GW='http://gateway-ll.test.ztoeco.com';
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const token=await page.evaluate(()=>localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
const call=async(p,body)=>{ const t=await page.evaluate(async({u,bb,tt})=>{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json',Authorization:tt,authtoken:tt,PlatformCode:'ZTOCC_PLATFORM_001','client-Type':'pc'},body:JSON.stringify(bb)});return await r.text();},{u:GW+p,bb:body,tt:token}); return t; };
// 试探客户下拉/仓库接口
for (const p of ['/phecda/api/cwbms/quotePlatformFee/getCustomerList','/phecda/api/cwbms/quotePlatformFee/customerList','/phecda/api/cwbms/quotePlatformFee/getCustomerPage']) {
  const r=await call(p,{page:1,pageSize:5});
  console.log(p,'=>',r.slice(0,200));
}
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
