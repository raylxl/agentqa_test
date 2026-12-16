import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const tables = Array.from(document.querySelectorAll('table'));
  return tables.map((t,i)=>({
    i, cls:(t.className||'').slice(0,50),
    parent: (t.parentElement && t.parentElement.className || '').slice(0,60),
    rows: t.querySelectorAll('tbody tr').length,
    ths: Array.from(t.querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean).slice(0,25),
    txt: t.innerText.slice(0,80).replace(/\n/g,' ')
  }));
});
console.log(JSON.stringify(info,null,1).slice(0,2500));
await b.close();
