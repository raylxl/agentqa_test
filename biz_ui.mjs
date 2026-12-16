import { chromium } from 'playwright';
export async function biz(){
  const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const pages = b.contexts()[0].pages();
  const p = pages.find(x => x.url().includes('jt-ll.test.ztoeco.com/app')) || pages.find(x=>x.url().includes('jt-ll'));
  const qf = p.frames().find(f => f.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu'));
  return {b,p,qf};
}
export async function clickTabJS(qf, name){
  await qf.evaluate((n)=>{
    const t = Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===n);
    if(t) t.click();
  }, name);
  await qf.waitForTimeout(1500);
}
export async function closeDlgs(qf){
  await qf.evaluate(()=>{
    document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}});
    document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}});
  });
  await qf.waitForTimeout(400);
}
export async function openAdd(qf, tab){
  await clickTabJS(qf, tab);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const b = Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='新增');
    if(b) b.click();
  });
  await qf.waitForTimeout(1800);
}
export async function dlgInfo(qf){
  return await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    if(!d) return null;
    return {title: (d.querySelector('.el-dialog__title')?.innerText||'').trim(), txt: d.innerText.replace(/\n/g,' | ').slice(0,2000)};
  });
}
