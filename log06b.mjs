import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
async function editTo(val){
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const ops=Array.from(bs[0].querySelector('tbody tr').querySelectorAll('td')).pop();
    const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='编辑');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(1800);
  await qf.evaluate((v)=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const inps=d.querySelector('table.el-table__body tbody tr').querySelectorAll('input');
    inps[2].value=String(v); inps[2].dispatchEvent(new Event('input',{bubbles:true})); inps[2].dispatchEvent(new Event('change',{bubbles:true}));
  }, val);
  await qf.waitForTimeout(400);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(1800);
}
async function approve(){
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const cb=bs[0].querySelector('tbody tr input[type=checkbox]');
    if(cb) cb.click();
  });
  await qf.waitForTimeout(400);
  await clickBtn(qf,'审核通过');
  await qf.waitForTimeout(1500);
}
async function recs(){
  await clickQuery(qf); await qf.waitForTimeout(1000);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const ops=Array.from(bs[0].querySelector('tbody tr').querySelectorAll('td')).pop();
    const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='更多');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(600);
  await qf.evaluate(()=>{
    const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='修改记录');
    if(it) it.click();
  });
  await qf.waitForTimeout(1800);
  const d=await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    return Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,110));
  });
  await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
  await qf.waitForTimeout(400);
  return d;
}
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','LOG-连续审核-01'); await clickQuery(qf); await qf.waitForTimeout(800);
await editTo(3);
await approve();
const n1=await recs(); console.log('第1轮(编辑3+审核) 记录数:', n1.length, JSON.stringify(n1.map(s=>s.slice(0,60))));
// 重新查询
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','LOG-连续审核-01'); await clickQuery(qf); await qf.waitForTimeout(800);
await editTo(4);
await approve();
const n2=await recs(); console.log('第2轮(编辑4+审核) 记录数:', n2.length); console.log(JSON.stringify(n2,null,1));
await b.close();
