import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
// 恢复业务页
if(!p.url().includes('warehouseOperationPrice')){
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3500);
}
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(500);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===process.argv[3]);
  if(t) t.click();
});
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1800);
const elh = await qf.evaluateHandle(()=>document.querySelector('.el-dialog input[type=file]'));
const el = elh.asElement();
console.log('el?', !!el);
if(!el){ await b.close(); process.exit(1); }
await el.setInputFiles(process.argv[2]);
await qf.waitForTimeout(1200);
// 抓导入请求
const reqs=[];
p.on('request', r=>{ if(r.url().toLowerCase().includes('import')) reqs.push(r.method()+' '+r.url().slice(0,160)); });
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const btn=Array.from(d.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(4000);
console.log('reqs=', JSON.stringify(reqs));
const res = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message, .el-message-box')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,300)));
console.log('RESULT:', JSON.stringify(res));
await b.close();
