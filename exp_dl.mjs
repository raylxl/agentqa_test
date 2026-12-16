import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway-ll')||u.includes('export')||u.includes('file')) reqs.push(r.method()+' '+u.slice(-100)); });
// 找导出任务表格第一行的下载按钮
const ok=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  // 找出所有含“仓链云仓-操作分拣费”的行
  const rows=Array.from(document.querySelectorAll('tr')).filter(tr=>tr.innerText.includes('操作分拣费'));
  if(!rows.length) return 'no row';
  const btn=Array.from(rows[0].querySelectorAll('button')).find(x=>x.innerText.trim()==='下载');
  if(btn){ btn.click(); return 'clicked'; }
  return 'no btn';
});
console.log('download click:', ok);
await f.waitForTimeout(3000);
console.log('reqs:', JSON.stringify(reqs.slice(0,10),null,1));
const dl=await f.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(dl));
await b.close();
