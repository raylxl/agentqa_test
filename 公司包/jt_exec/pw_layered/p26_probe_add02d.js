const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const day = E.day;
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  // 看几个残留：全空键包括哪些？试 W70/370 + 空客户空仓
  for (const [cc,sf] of [['W70',370],['W80',360]]) {
    const r = await L.mkQuote(call, `P26必填校验A1${TS}x${cc}`, { costCode:cc, settFlow:sf, specialAttributes:null, customerCode:null, customerName:null, businessWhCode:null, businessWhName:null, operateWhCode:null, operateWhName:null, partnerCode:null, start: day(450), end: day(452), detail:[{unitPrice:12.3456,beginValue:0,endValue:100.5,minPrice:null,maxPrice:null,detailModel:'TIER',orderIndex:1}] });
    console.log(cc, JSON.stringify(r.resp).slice(0, 150), r.row ? 'id='+r.row.id : '');
    if (r.row) { await L.del(call, [r.row.id]).catch(()=>{}); }
    await L.sleep(200);
  }
  // 查 auditStatus=0 残留几条 full null 键
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
