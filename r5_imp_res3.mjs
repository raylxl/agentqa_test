import { biz } from './biz_ui.mjs';
const {b,p} = await biz();
const fs = p.frames();
console.log(fs.map((f,i)=>i+': '+f.url().slice(0,110)).join('\n'));
const f = fs.find(x=>x.url()==='http://jt-ll.test.ztoeco.com/#/wquote/importFile');
console.log('inner?', !!f);
if(f){
  const r = await f.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,900));
  console.log(r);
}
await b.close();
