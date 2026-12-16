import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
// 用页面内 fetch 调 getPageList 接口（复用登录态）
const res = await p.evaluate(async ()=>{
  const r = await fetch('http://jt-ll.test.ztoeco.com/api/warehouse/quoteOperateSort/getPageList',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pageIndex:1,pageSize:10,quoteCode:'SF093049'})});
  return await r.text();
});
console.log(res.slice(0,600));
await b.close();
