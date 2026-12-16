import { biz, clickTabJS, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'包装服务费'); await closeDlgs(qf);
await openAdd(qf,'包装服务费');

async function fillBase(){
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const inp=d.querySelector('input[placeholder="请输入报价名称"]');
    if(inp){ inp.value='包装_包材_0125'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); }
  });
  // 结算流向
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
    const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('结算流向'));
    const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
  });
  await qf.waitForTimeout(600);
  await qf.evaluate(()=>{
    const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim().includes('总部收业务仓'));
    if(o) o.click();
  });
  await qf.waitForTimeout(500);
  // 日期
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const dates=Array.from(d.querySelectorAll('input')).filter(i=>i.placeholder.includes('日期'));
    dates[0].value='2027-01-05'; dates[0].dispatchEvent(new Event('input',{bubbles:true})); dates[0].dispatchEvent(new Event('change',{bubbles:true}));
    dates[1].value='2027-01-25'; dates[1].dispatchEvent(new Event('input',{bubbles:true})); dates[1].dispatchEvent(new Event('change',{bubbles:true}));
  });
  await qf.waitForTimeout(500);
}
await fillBase();
// 选包材（输入关键词 冰袋）
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const sels=Array.from(d.querySelectorAll('.el-select')).filter(vis);
  const s=sels[sels.length-1];
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const inp=Array.from(document.querySelectorAll('.el-select__input')).find(x=>!!(x.offsetWidth||x.offsetHeight));
  if(inp){ inp.value='冰袋'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(900);
const opts1=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.replace(/\n/g,'/').trim()).slice(0,5));
console.log('冰袋下拉:', JSON.stringify(opts1));
await qf.evaluate(()=>{
  const inp=Array.from(document.querySelectorAll('.el-select__input')).find(x=>!!(x.offsetWidth||x.offsetHeight));
  if(inp){ inp.value='纸箱'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(900);
const opts2=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.replace(/\n/g,'/').trim()).slice(0,5));
console.log('纸箱下拉:', JSON.stringify(opts2));
// 选中「邮政5号纸箱」
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).find(e=>e.innerText.includes('邮政5号泡沫箱')||e.innerText.includes('邮政5号纸箱'));
  if(o) o.click();
});
await qf.waitForTimeout(700);
const sel=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return d.innerText.replace(/\n/g,' | ').slice(250,600);
});
console.log('选中后:', sel);
await b.close();
