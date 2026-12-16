import { biz, clickTabJS, closeDlgs, openAdd, dlgInfo } from './biz_ui.mjs';
const {b,qf} = await biz();
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
for (const n of names){
  await closeDlgs(qf);
  await openAdd(qf, n);
  const info = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    if(!d) return null;
    // 字段标签：找所有 .el-form-item 的 label
    const fis = Array.from(d.querySelectorAll('.el-form-item')).filter(vis);
    const labels = fis.map(fi=>(fi.querySelector('.el-form-item__label')?.innerText||fi.querySelector('label')?.innerText||'').trim()).filter(Boolean);
    // 下拉控件文本
    const sels = Array.from(d.querySelectorAll('.el-select')).filter(vis).map(s=>s.innerText.replace(/\n/g,' ').trim().slice(0,30));
    // 表头 of detail table inside dialog
    const ths = Array.from(d.querySelectorAll('table th')).map(e=>e.innerText.trim()).filter(Boolean);
    return {labels:[...new Set(labels)], sels, ths, txt:d.innerText.replace(/\n/g,' | ').slice(0,1500)};
  });
  console.log('====== TAB', n);
  console.log(JSON.stringify(info,null,1));
  await closeDlgs(qf);
}
await b.close();
