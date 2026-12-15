const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const day = E.day;
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  for (const [s,e] of [[460,462],[470,472],[480,482],[490,492],[500,502]]) {
    const nm = `P26必填校验A1${TS}`;
    const r = await L.mkQuote(call, nm, { costCode:'W80', settFlow:360, specialAttributes:null, customerCode:null, customerName:null, businessWhCode:null, businessWhName:null, operateWhCode:null, operateWhName:null, partnerCode:null, start: day(s), end: day(e), detail:[{unitPrice:12.3456,beginValue:0,endValue:100.5,minPrice:null,maxPrice:null,detailModel:'TIER',orderIndex:1}] });
    console.log(s, JSON.stringify(r.resp).slice(0, 120), r.row ? 'id='+r.row.id : '');
    if (r.row) { await L.del(call, [r.row.id]).catch(()=>{}); break; }
    await L.sleep(300);
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
