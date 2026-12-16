import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
if(!qf) console.log('no qf, url=', p.url());
// 点确定
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const box=Array.from(document.querySelectorAll('.el-message-box')).filter(v).pop();
  if(box){ const btn=Array.from(box.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); }
});
const seen=[];
p.on('response', async (r)=>{
  if(r.url().toLowerCase().includes('import')) seen.push(r.url().slice(0,180));
});
await p.waitForTimeout(4000);
console.log('url=', p.url().slice(0,110));
const fs = p.frames().filter(x=>x.url().includes('importFile'));
console.log('frames:', fs.map(x=>x.url()));
for(const f of fs){
  const txt = await f.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,900));
  console.log('---', txt.slice(0,700));
}
await b.close();
