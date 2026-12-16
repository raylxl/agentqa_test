import { connect, qframe } from './ui_lib.mjs';
export async function clickTabJS(qf, name){
  await qf.evaluate((n)=>{
    const tabs = Array.from(document.querySelectorAll('.el-tabs__item'));
    const t = tabs.find(x=>x.innerText.trim()===n);
    if(t) t.click();
  }, name);
  await qf.waitForTimeout(1500);
}
