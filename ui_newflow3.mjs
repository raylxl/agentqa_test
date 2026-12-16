import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await clickTab(qf, '存储费');
await qf.waitForTimeout(1500);
// 点击可见的「新增」按钮
const clicked = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btns = Array.from(document.querySelectorAll('button')).filter(vis);
  const b = btns.find(x=>x.innerText.trim()==='新增');
  if(b){ b.click(); return true; }
  return false;
});
console.log('clicked:', clicked);
await qf.waitForTimeout(2000);
const dlg = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  if(!d) return null;
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const title = d.querySelector('.el-dialog__title')?.innerText.trim() || '';
  const labels = Array.from(d.querySelectorAll('.el-form-item__label')).map(e=>e.innerText.trim()).filter(Boolean);
  return {title, labels, visible: vis(d)};
});
console.log('DIALOG:', JSON.stringify(dlg));
await b.close();
