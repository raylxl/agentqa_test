import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
const btns = await qf.evaluate(()=>Array.from(document.querySelectorAll('button')).map((e,i)=>({
  i, txt:(e.innerText||'').trim().slice(0,20), vis:!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length),
  cls:(e.className||'').slice(0,50)
})).filter(x=>x.vis));
console.log(JSON.stringify(btns,null,1).slice(0,1500));
await b.close();
