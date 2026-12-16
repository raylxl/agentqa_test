import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const d = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(vis);
  if(!ds.length) return 'no dlg';
  const dl=ds[0];
  // 读所有字段：dataindex 值 + 输入值
  const fields={};
  dl.querySelectorAll('[dataindex]').forEach(el=>{
    const di=el.getAttribute('dataindex');
    const inp=el.querySelector('input,textarea');
    const sel=el.querySelector('.el-select__placeholder,.el-select__selected-item');
    fields[di]= inp? (inp.value||inp.placeholder||'') : (sel? sel.innerText.trim(): el.innerText.trim().slice(0,40));
  });
  const inputs=Array.from(dl.querySelectorAll('input')).map(i=>({ph:i.placeholder, v:i.value, dis:i.disabled, max:i.getAttribute('max'), min:i.getAttribute('min')}));
  return {title:(dl.querySelector('.el-dialog__header')?.innerText||'').trim(), fields, inputs: inputs.slice(0,40)};
});
console.log(JSON.stringify(d,null,1).slice(0,3000));
await b.close();
