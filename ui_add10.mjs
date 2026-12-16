import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);

async function openAdd(tab){
  await clickTab(qf, tab);
  await qf.waitForTimeout(1200);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const btns = Array.from(document.querySelectorAll('button')).filter(vis);
    const b = btns.find(x=>x.innerText.trim()==='新增');
    if(b) b.click();
  });
  await qf.waitForTimeout(1800);
}
async function closeDlg(){
  await qf.evaluate(()=>{
    const x = document.querySelector('.el-dialog__headerbtn');
    if(x) x.click();
  });
  await qf.waitForTimeout(800);
}

// 操作/分拣 页签新增 -> 看费用名称下拉默认值及订单类型/计费维度联动
await openAdd('操作/分拣');
const info = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  if(!d) return null;
  const txt = d.innerText.replace(/\n/g,' | ').slice(0,700);
  return {txt};
});
console.log('DLG TEXT:', info?.txt);
await closeDlg();
await b.close();
