import { connect, qframe } from './ui_lib.mjs';
import { clickTabJS } from './ui_clicktab.mjs';
const {b, p} = await connect();
const qf = qframe(p);

async function openAdd(tab){
  await clickTabJS(qf, tab);
  await qf.waitForTimeout(1000);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const btns = Array.from(document.querySelectorAll('button')).filter(vis);
    const b = btns.find(x=>x.innerText.trim()==='新增');
    if(b) b.click();
  });
  await qf.waitForTimeout(1800);
}
async function closeDlg(){
  await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
  await qf.waitForTimeout(900);
}

// ADD-10：先看操作费默认值，再切费用名称为分拣费
await openAdd('操作/分拣');
let r = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  // 找各种 select 的当前值
  const sels = Array.from(d.querySelectorAll('.el-select')).map(s=>{
    const inp = s.querySelector('input');
    return {ph: inp?inp.placeholder:'', val: inp?inp.value:'', txt: s.innerText.replace(/\s+/g,' ').slice(0,30)};
  });
  return sels;
});
console.log('操作费默认:', JSON.stringify(r));
await closeDlg();
await b.close();
