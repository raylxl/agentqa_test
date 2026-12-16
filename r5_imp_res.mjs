import { biz } from './biz_ui.mjs';
const {b,p} = await biz();
const f = p.frames().find(x=>x.url().includes('wquote/importFile'));
console.log('url', p.url());
if(f){
  const r = await f.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const hs=Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
    const ths=hs.length? Array.from(hs[0].querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean):[];
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())):[];
    return {ths, rows, total:(document.body.innerText.match(/共\s*(\d+)\s*条/)||[])[0]||'', txt: document.body.innerText.replace(/\n+/g,' | ').slice(0,1200)};
  });
  console.log(JSON.stringify(r,null,1).slice(0,3000));
}
await b.close();
