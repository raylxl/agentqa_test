import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await qf.waitForTimeout(1500);
const dlg = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  if(!d) return null;
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  // 读 dialog 内所有元素文本结构
  const formItems = Array.from(d.querySelectorAll('.el-form-item')).slice(0,30).map(fi=>{
    const l = fi.querySelector('.el-form-item__label');
    return l? l.innerText.trim() : (fi.innerText||'').replace(/\s+/g,' ').slice(0,30);
  });
  const inputs = Array.from(d.querySelectorAll('input,select,textarea')).slice(0,30).map(e=>({
    ph:e.placeholder||'', type:e.type, val:e.value||'', cls:(e.className||'').slice(0,30)
  }));
  return {html: d.innerHTML.slice(0,300), formLabels: formItems, inputs: inputs.slice(0,20)};
});
console.log(JSON.stringify(dlg,null,1).slice(0,2500));
await b.close();
