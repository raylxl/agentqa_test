import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const panes = document.querySelectorAll('.el-tab-pane');
  const out = [];
  panes.forEach((pane,i)=>{
    out.push({i, cls:(pane.className||'').slice(0,60), style:(pane.getAttribute('style')||'').slice(0,60), tables: pane.querySelectorAll('table').length, txt: pane.innerText.slice(0,60).replace(/\n/g,' ')});
  });
  return {count: panes.length, out};
});
console.log(JSON.stringify(info,null,1).slice(0,2000));
await b.close();
