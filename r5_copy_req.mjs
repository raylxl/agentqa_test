import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const d = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v);
  if(!ds.length) return 'no dlg';
  const dl=ds.pop();
  const inputs=Array.from(dl.querySelectorAll('input')).slice(0,20).map(i=>({ph:i.placeholder, v:i.value}));
  return {title:(dl.querySelector('.el-dialog__header')?.innerText||'').trim(), inputs};
});
console.log(JSON.stringify(d).slice(0,1500));
await b.close();
