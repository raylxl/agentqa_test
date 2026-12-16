import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const vis = (el)=> !!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const tables = Array.from(document.querySelectorAll('table')),
        headers = [],
        bodies = [];
  tables.forEach(t=>{
    if (t.className.includes('header')) headers.push(t);
    else if (t.className.includes('body')) bodies.push(t);
  });
  return {
    headerCount: headers.length,
    bodyCount: bodies.length,
    visibleHeaders: headers.map(t=>({vis:vis(t), ths:Array.from(t.querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean)})),
    visibleBodies: bodies.map(t=>({vis:vis(t), rows:t.querySelectorAll('tbody tr').length})),
  };
});
console.log(JSON.stringify(info,null,1).slice(0,3000));
await b.close();
