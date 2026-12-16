import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
// 关掉弹窗重来干净测试：操作费 → 看计费维度选项；选 SKU；切分拣费→ 看选项；切回操作费→ 看选项
// 先确保弹窗关闭
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(800);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btns = Array.from(document.querySelectorAll('button')).filter(vis);
  const x = btns.find(x=>x.innerText.trim()==='新增');
  if(x) x.click();
});
await qf.waitForTimeout(1800);

async function pickFee(name){
  await qf.evaluate(()=>{
    const d=document.querySelector('.el-dialog'); const s=d.querySelectorAll('.el-select')[0];
    (s.querySelector('.el-select__wrapper')||s).click();
  });
  await qf.waitForTimeout(900);
  await qf.evaluate((nm)=>{
    const items = Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight);
    (items.find(e=>e.innerText.trim()===nm)||{click(){}}).click();
  }, name);
  await qf.waitForTimeout(1000);
}
async function openDim(){
  await qf.evaluate(()=>{
    const d=document.querySelector('.el-dialog'); const sels=d.querySelectorAll('.el-select');
    const s=sels[sels.length-1];
    (s.querySelector('.el-select__wrapper')||s).click();
  });
  await qf.waitForTimeout(900);
  const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight).map(e=>e.innerText.trim()));
  // close by clicking elsewhere
  await qf.evaluate(()=>{ const o=document.querySelector('.el-overlay-dialog, body'); if(o) o.click(); });
  await qf.waitForTimeout(500);
  return opts;
}
await pickFee('操作费');
console.log('操作费后维度选项:', JSON.stringify(await openDim()));
await pickFee('分拣费');
console.log('分拣费后维度选项:', JSON.stringify(await openDim()));
await pickFee('操作费');
console.log('切回操作费后维度选项:', JSON.stringify(await openDim()));
await b.close();
