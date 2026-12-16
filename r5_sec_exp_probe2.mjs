import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// dump states of 导出 buttons
const info = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('button')).filter(v);
  return bs.filter(x=>['导出','新增','导入'].includes(x.innerText.trim())).map(x=>({t:x.innerText.trim(), dis:x.disabled, cls:x.className.slice(0,80), vis:v(x), rect:x.getBoundingClientRect().toJSON? {w:x.getBoundingClientRect().width,h:x.getBoundingClientRect().height}:null}));
});
console.log(JSON.stringify(info).slice(0,500));
const r = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(!b) return 'no'; b.click(); return 'clicked '+b.className.slice(0,30); });
console.log(r);
await qf.waitForTimeout(2000);
const after = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); return {boxes:Array.from(document.querySelectorAll('.el-message-box')).filter(v).length, msgs:Array.from(document.querySelectorAll('.el-message')).filter(v).map(x=>x.innerText.trim()), dlg:Array.from(document.querySelectorAll('.el-dialog')).filter(v).length}; });
console.log(JSON.stringify(after));
await b.close();
