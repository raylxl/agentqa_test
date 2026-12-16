import { chromium } from 'playwright';
export async function connect(){
  const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const pages = b.contexts()[0].pages();
  const p = pages.find(x => x.url().includes('jt-ll.test.ztoeco.com/app')) || pages.find(x=>x.url().includes('jt-ll')) || pages[0];
  return {b, p};
}
export function qframe(p){
  const frames = p.frames();
  return frames.find(f => /jt-ll.*test.*ztoeco.*\/#\/warehouse-menu/.test(f.url())) || frames.find(f=>f.url().includes('warehouseOperationPrice') && f !== p.mainFrame()) || p.mainFrame();
}
export async function tabs(qf){
  return await qf.evaluate(() => Array.from(document.querySelectorAll('.el-tabs__item')).map(e=>e.innerText.trim()));
}
export async function clickTab(qf, name){
  const el = qf.locator('.el-tabs__item', {hasText:name}).first();
  await el.click();
  await qf.waitForTimeout(1500);
}
