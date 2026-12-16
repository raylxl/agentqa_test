import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const dlg = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  if(!d) return null;
  // 看 dialog 内结构：是否 iframe
  const ifr = d.querySelectorAll('iframe').length;
  const txt = d.innerText.replace(/\n/g,' | ').slice(0,800);
  // 各种标签
  const labels = Array.from(d.querySelectorAll('.el-form-item')).map(fi=>{
    const l = fi.querySelector('label');
    return (l? l.innerText.trim():'') || (fi.innerText||'').replace(/\s+/g,' ').slice(0,25);
  });
  return {ifr, txt, labels: labels.slice(0,30)};
});
console.log(JSON.stringify(dlg,null,1).slice(0,2000));
await b.close();
