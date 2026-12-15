const { chromium } = require('playwright');
const GW='http://gateway-ll.test.ztoeco.com';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const token=await page.evaluate(()=>localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
const call=async(p,body)=>{ const t=await page.evaluate(async({u,bb,tt})=>{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json',Authorization:tt,authtoken:tt,PlatformCode:'ZTOCC_PLATFORM_001','client-Type':'pc'},body:JSON.stringify(bb)});return await r.text();},{u:GW+p,bb:body,tt:token}); return t; };

// 1) 现有数据里有哪些 customerCode / businessWhCode（抽样 100 条）
const q=JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList',{page:1,pageSize:100}));
const items=(q.data||{}).items||[];
const cust=new Set(), biz=new Set(), op=new Set();
for(const x of items){ if(x.customerCode) cust.add(x.customerCode+'|'+(x.customerName||'')); if(x.businessWhCode) biz.add(x.businessWhCode+'|'+(x.businessWhName||'')); if(x.operateWhCode) op.add(x.operateWhCode+'|'+(x.operateWhName||'')); }
console.log('cust:', [...cust].slice(0,20));
console.log('biz:', [...biz].slice(0,20));
console.log('op:', [...op].slice(0,10));

// 2) 抓客户下拉请求：点新增→点客户 select
const f0=()=>page.frames()[0];
const reqs=[];
page.on('request',r=>{ if(/customer|cust|wh|warehouse/i.test(r.url()) && /phecda|api/.test(r.url())) reqs.push(r.method()+' '+r.url()+' :: '+(r.postData()||'').slice(0,120)); });
try{
  await f0().locator('button:has-text("新增")').first().click({timeout:12000});
  await sleep(3000);
  const sel=f0().locator('.el-dialog .el-select').nth(3);
  await sel.click({timeout:8000});
  await sleep(2500);
}catch(e){ console.log('ui err',e.message); }
console.log('--- reqs ---');
console.log(reqs.slice(0,25).join('\n'));
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
