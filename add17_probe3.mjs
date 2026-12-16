import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'包装服务费');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const sels=Array.from(d.querySelectorAll('.el-select')).filter(vis);
  const s=sels[sels.length-1];
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).find(e=>e.innerText.includes('邮政5号泡沫箱'));
  if(o) o.click();
});
await qf.waitForTimeout(800);
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('tbody tr')).filter(vis);
  return trs.map(tr=>{
    const tds=Array.from(tr.querySelectorAll('td')).map(td=>({
      txt: td.innerText.replace(/\n/g,' ').trim().slice(0,40),
      hasInput: !!td.querySelector('input'),
      inputDisabled: td.querySelector('input')? td.querySelector('input').disabled : null,
      inputCls: td.querySelector('input')? td.querySelector('input').className.slice(0,50):null,
      isSelect: !!td.querySelector('.el-select'),
      selTxt: td.querySelector('.el-select')? td.querySelector('.el-select').innerText.trim().slice(0,30):null
    }));
    return tds;
  });
});
console.log(JSON.stringify(r,null,1));
await closeDlgs(qf);
await b.close();
