import { biz, clickTabJS } from './biz_ui.mjs';
const {b,qf} = await biz();
for(const t of ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费']){
  await clickTabJS(qf,t);
  const info = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const btns = Array.from(document.querySelectorAll('button')).filter(vis).map(x=>x.innerText.trim()).filter(Boolean);
    return {btns:[...new Set(btns)]};
  });
  console.log(t, JSON.stringify(info.btns));
}
await b.close();
