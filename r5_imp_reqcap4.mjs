import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(/Task|task|wquote|import/i.test(u)&&!u.includes('ai-assistant')&&!u.includes('collector')) reqs.push(r.method()+' '+u.slice(0,220)); });
await p.waitForTimeout(2000);
console.log('url=', p.url());
console.log('reqs:', reqs.join('\n').slice(0,2000));
const f = p.frames().find(x=>x.url()==='http://jt-ll.test.ztoeco.com/#/wquote/importFile');
if(f){
  // 刷新列表
  await f.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
  await p.waitForTimeout(3000);
}
console.log('after query reqs:', reqs.join('\n').slice(0,2000));
await b.close();
