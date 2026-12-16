import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
const inputs = await qf.evaluate(()=>{
  return Array.from(document.querySelectorAll('input')).map((e,i)=>({
    i, ph: e.placeholder||'', type:e.type||'', cls:(e.className||'').slice(0,40),
    visible: !!(e.offsetWidth||e.offsetHeight)
  })).filter(x=>x.visible);
});
console.log(JSON.stringify(inputs, null, 1));
await b.close();
