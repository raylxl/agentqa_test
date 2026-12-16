import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
export async function readTable(qf){
  return await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const hs=Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
    const ths=hs.length? Array.from(hs[0].querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean):[];
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())):[];
    return {ths, rows, total: (document.body.innerText.match(/共\s*(\d+)\s*条/)||[])[0]||''};
  });
}
export async function setQuery(qf, di, val){
  await qf.evaluate(({di,val})=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="'+di+'"]')).filter(vis)[0];
    if(!col) return null;
    const inp = col.querySelector('input.el-input__inner');
    if(inp){
      inp.value = val;
      inp.dispatchEvent(new Event('input',{bubbles:true}));
      inp.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }, {di,val});
  await qf.waitForTimeout(400);
}
export async function clickQuery(qf){
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='查询');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(2000);
}
export async function clickBtn(qf, name){
  return await qf.evaluate((n)=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()===n);
    if(btn){ btn.click(); return true; }
    return false;
  }, name);
}
