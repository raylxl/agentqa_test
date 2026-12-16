import { biz, clickTabJS, openAdd, closeDlgs, dlgInfo } from './biz_ui.mjs';
const {b,qf} = await biz();
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
const out={};
for (const n of names){
  await clickTabJS(qf,n);
  // 查询区 费用名称 下拉枚举
  const qopts = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="costCode"]')).filter(vis)[0];
    if(!col) return null;
    const sel = col.querySelector('.el-select');
    if(sel) sel.click();
    return null;
  });
  await qf.waitForTimeout(800);
  const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
  out[n]={queryCostOpts: opts};
  await closeDlgs(qf);
}
console.log(JSON.stringify(out,null,1));
await b.close();
