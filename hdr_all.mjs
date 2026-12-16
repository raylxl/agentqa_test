import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
for(const n of names){
  await closeDlgs(qf);
  await clickTabJS(qf,n);
  const r = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const hs = Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
    const ths = hs.length? Array.from(hs[0].querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean):[];
    return ths;
  });
  console.log(n, r.length, JSON.stringify(r));
}
await b.close();
