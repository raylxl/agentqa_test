// 读当前视角的机构树面板
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4500); }
for(const f of p.frames()){
  if(!f.url().startsWith('http://jt-ll.test.ztoeco.com/#')) continue;
  const t = await f.evaluate(()=>{
    const sel = ['.el-tree','.org-tree','.el-tree-node','.ztocc-tree','aside','.left-tree'];
    const out={};
    for(const s of sel){ const els=Array.from(document.querySelectorAll(s)); if(els.length) out[s]=els.length; }
    return {out, txt: (document.querySelector('.el-tree')?.innerText||'').slice(0,300)};
  }).catch(e=>({err:String(e)}));
  console.log(f.url().slice(0,90), JSON.stringify(t));
}
await b.close();
