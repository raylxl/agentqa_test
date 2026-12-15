const { chromium } = require('playwright');
const GW='http://gateway-ll.test.ztoeco.com';
(async()=>{
const b=await chromium.connectOverCDP('http://127.0.0.1:9334',{timeout:60000});
const ctx=b.contexts()[0];
const page=ctx.pages().find(p=>(p.url()||'').includes('platformPrice'));
const token=await page.evaluate(()=>localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
const call=async(p,body)=>{ return await page.evaluate(async({u,bb,tt})=>{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json',Authorization:tt,authtoken:tt,PlatformCode:'ZTOCC_PLATFORM_001','client-Type':'pc'},body:JSON.stringify(bb)});return await r.text();},{u:GW+p,bb:body,tt:token}); };
const q=JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList',{page:1,pageSize:5}));
const it=(q.data.items||[])[0];
const d=JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail',{id:it.id}));
console.log('detail keys:', Object.keys(d.data||{}).join(','));
console.log(JSON.stringify(d.data,null,1).slice(0,1500));
await b.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
