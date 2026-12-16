import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,p,qf} = await biz();
const tab = process.argv[2] || '操作/分拣';
const file = process.argv[3];
// 若不在业务页则先恢复
if(!p.url().includes('warehouseOperationPrice')){
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(3500);
}
const {qfn} = await (async()=>{
  const f = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
  return {qfn:f};
})();
console.log('bizFrame?', !!qfn, 'url=', p.url().slice(0,90));
await closeDlgs(qfn);
await clickTabJS(qfn, tab);
await qfn.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qfn.waitForTimeout(1800);
const elh = await qfn.evaluateHandle(()=>document.querySelector('.el-dialog input[type=file]'));
const el = elh.asElement();
console.log('el?', !!el);
if(!el){ await b.close(); process.exit(1); }
await el.setInputFiles(file);
await qfn.waitForTimeout(1500);
await qfn.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  if(!d) return;
  const btn=Array.from(d.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qfn.waitForTimeout(4000);
const res = await qfn.evaluate(()=>{
  const msgs = Array.from(document.querySelectorAll('.el-message, .el-message-box')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,300));
  return {msgs};
});
console.log('RESULT:', JSON.stringify(res));
// 点确定看结果
await qfn.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const box=Array.from(document.querySelectorAll('.el-message-box')).filter(v).pop();
  if(!box) return;
  const btn=Array.from(box.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await p.waitForTimeout(3500);
console.log('url=', p.url().slice(0,100));
await b.close();
