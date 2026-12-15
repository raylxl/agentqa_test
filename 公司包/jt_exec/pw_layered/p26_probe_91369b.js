const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const day = E.day, ms = E.ms, D0=86400000;
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  // 试过去窗 + 同 W80 全空键
  for (const [s,e] of [[-100,-90],[-300,-290],[-60,-50]]) {
    const r = await L.mkQuote(call, `P26必填A1past${TS}${s}`, { costCode:'W80', settFlow:360, specialAttributes:null, customerCode:null, customerName:null, businessWhCode:null, businessWhName:null, operateWhCode:null, operateWhName:null, partnerCode:null, start: day(s), end: day(e), detail:[{unitPrice:12.3456,beginValue:0,endValue:100.5,minPrice:null,maxPrice:null,detailModel:'TIER',orderIndex:1}] });
    console.log('past',s, JSON.stringify(r.resp).slice(0,120), r.row?'id='+r.row.id:'');
    if (r.row) { await L.del(call,[r.row.id]).catch(()=>{}); await L.sleep(200); }
  }
  // 试远未来 2031+
  for (const [s,e] of [[1900,1902],[2000,2002]]) {
    const r = await L.mkQuote(call, `P26必填A1fut${TS}${s}`, { costCode:'W80', settFlow:360, specialAttributes:null, customerCode:null, customerName:null, businessWhCode:null, businessWhName:null, operateWhCode:null, operateWhName:null, partnerCode:null, start: day(s), end: day(e), detail:[{unitPrice:12.3456,beginValue:0,endValue:100.5,minPrice:null,maxPrice:null,detailModel:'TIER',orderIndex:1}] });
    console.log('fut',s, JSON.stringify(r.resp).slice(0,120), r.row?'id='+r.row.id:'');
    if (r.row) { await L.del(call,[r.row.id]).catch(()=>{}); await L.sleep(200); }
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
