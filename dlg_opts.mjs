import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();

// 打开某个 .el-dialog 内第 idx 个 select 的下拉，取可见项
async function selOpts(qf, idx){
  await qf.evaluate((i)=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const sels = Array.from(d.querySelectorAll('.el-select')).filter(vis);
    const s = sels[i];
    if(!s) return;
    const w = s.querySelector('.el-select__wrapper')||s;
    w.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  }, idx);
  await qf.waitForTimeout(700);
  const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
  // close dropdown by clicking dialog title
  await qf.evaluate(()=>{ const t=document.querySelector('.el-dialog__title'); if(t) t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); });
  await qf.waitForTimeout(300);
  return opts;
}

const cfg = [
  {tab:'存储费', sels:['温层','计费维度']},
  {tab:'操作/分拣', sels:['费用名称','订单类型','特殊属性','计费维度']},
  {tab:'包装服务费', sels:['包材耗材']},
  {tab:'装卸/出入库', sels:['费用名称','订单类型']},
  {tab:'拦截费', sels:['订单类型','特殊属性']},
];
for(const c of cfg){
  await closeDlgs(qf);
  await openAdd(qf, c.tab);
  const info = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    return Array.from(d.querySelectorAll('.el-select')).filter(vis).map((s,i)=>({i, txt:s.innerText.replace(/\n/g,' ').trim().slice(0,24)}));
  });
  console.log('======', c.tab, JSON.stringify(info));
  for(const nm of c.sels){
    const idx = info.findIndex(x=>x.txt.includes(nm)||x.txt==='');
    console.log('  ', nm, 'idx', idx, JSON.stringify(await selOpts(qf, idx)));
  }
  await closeDlgs(qf);
}
await b.close();
