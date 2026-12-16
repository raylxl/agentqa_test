import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'包装服务费');
// 找到包材耗材 select 并输入关键词「冰袋」
async function search(kw){
  await qf.evaluate((k)=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const sels=Array.from(d.querySelectorAll('.el-select')).filter(vis);
    const s=sels[sels.length-1];
    const w=s.querySelector('.el-select__wrapper')||s;
    w.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    const inp=s.querySelector('input.el-select__input');
    if(inp){ inp.value=k; inp.dispatchEvent(new Event('input',{bubbles:true})); }
  }, kw);
  await qf.waitForTimeout(900);
  const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.replace(/\n/g,'/').trim()));
  await qf.evaluate(()=>{ const t=document.querySelector('.el-dialog__title'); if(t) t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); });
  await qf.waitForTimeout(300);
  return opts;
}
console.log('冰袋:', JSON.stringify(await search('冰袋')).slice(0,600));
console.log('纸箱:', JSON.stringify(await search('纸箱')).slice(0,800));
await closeDlgs(qf);
await b.close();
