import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3500);
}
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(t) t.click(); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1800);
const elh = await qf.evaluateHandle(()=>document.querySelector('.el-dialog input[type=file]'));
await elh.asElement().setInputFiles('/tmp/tpl/imp01_sort_b.xlsx');
await qf.waitForTimeout(1000);
let cap=null;
p.on('response', async (r)=>{
  if(r.url().toLowerCase().includes('fileimport')){
    try{ cap = {url:r.url(), status:r.status(), body:(await r.text()).slice(0,600)}; }catch(e){ cap={err:String(e)} }
  }
});
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const btn=Array.from(d.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(5000);
console.log('CAP:', JSON.stringify(cap));
const res = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message, .el-message-box')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,300)));
console.log('RESULT:', JSON.stringify(res));
await b.close();
