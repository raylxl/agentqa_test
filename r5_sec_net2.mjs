import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
// 用独立监听器，抓所有非静态请求
const seen=[];
p.on('request', r=>{ if(/gateway|phecda|export|excelTask/i.test(r.url()) && !/\.(js|css|png|svg|woff)/.test(r.url())) seen.push({m:r.method(), u:r.url().slice(0,140), d:(r.postData()||'').slice(0,120)}); });
// 强制点导出按钮（即使 loading 也点）
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
if(qf){
  await qf.evaluate(()=>{ const b=Array.from(document.querySelectorAll('button')).find(x=>x.innerText.trim()==='导出'); if(b){ b.disabled=false; b.classList.remove('is-disabled','is-loading'); b.click(); } });
  await p.waitForTimeout(3000);
}
// 看页面是否有 message
const box = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; return x? x.innerText.replace(/\n/g,' | ').slice(0,100):'no box'; });
console.log('box:', box);
console.log('seen count', seen.length);
seen.slice(-8).forEach(s=>console.log(JSON.stringify(s).slice(0,200)));
await b.close();
