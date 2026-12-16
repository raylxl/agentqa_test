import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const tab = process.argv[3];
const file = process.argv[2];
if(!p.url().includes('warehouseOperationPrice')){
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3800);
}
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(500);
await qf.evaluate((t)=>{
  const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t);
  if(it) it.click();
}, tab);
await qf.waitForTimeout(1600);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1800);
const el = (await qf.evaluateHandle(()=>document.querySelector('.el-dialog input[type=file]'))).asElement();
console.log('file input?', !!el);
if(!el){ await b.close(); process.exit(1); }
await el.setInputFiles(file);
await qf.waitForTimeout(1200);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const btn=Array.from(d.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(4000);
const res = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message, .el-message-box')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,200)));
console.log('RESULT:', JSON.stringify(res));
// 点确定
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const box=Array.from(document.querySelectorAll('.el-message-box')).filter(v).pop();
  if(box){ const btn=Array.from(box.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); }
});
await p.waitForTimeout(3500);
console.log('url=', p.url().slice(0,100));
await b.close();
