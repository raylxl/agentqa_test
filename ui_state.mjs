import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const activeTab = document.querySelector('.el-tabs__item.is-active')?.innerText.trim();
  const body = document.querySelectorAll('table.el-table__body').length;
  const hdr = document.querySelectorAll('table.el-table__header').length;
  const visBody = Array.from(document.querySelectorAll('table.el-table__body')).filter(vis).length;
  const txt = document.body.innerText.slice(0,200).replace(/\n/g,' | ');
  return {activeTab, body, hdr, visBody, txt};
});
console.log(JSON.stringify(r,null,1));
await b.close();
