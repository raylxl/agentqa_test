const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const day = E.day, ms = E.ms;
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const nm = `P26必填校验A1${TS}`;
  // 复现步骤6：非必填留空
  const r = await L.mkQuote(call, nm, { costCode:'W80', settFlow:360, specialAttributes:null, customerCode:null, customerName:null, businessWhCode:null, businessWhName:null, operateWhCode:null, operateWhName:null, partnerCode:null, start: day(450), end: day(452), detail:[{unitPrice:12.3456,beginValue:0,endValue:100.5,minPrice:null,maxPrice:null,detailModel:'TIER',orderIndex:1}] });
  console.log('resp:', JSON.stringify(r.resp).slice(0, 300));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
