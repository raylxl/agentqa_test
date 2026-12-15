const L = require('./p26_lib.js');
const fs=require('fs');
(async () => {
  const { b, call } = await L.attach();
  // 看 QRY-02 的造数为何失败：重放一条
  const TS = Date.now().toString().slice(-5);
  const r = await L.mkQuote(call, `P26DBG${TS}`, {
    costCode:'W70',settFlow:370,specialAttributes:null,
    customerCode:'Q20261107002',customerName:'陆潇雷上海青浦仓客户三',
    businessWhCode:'L230302',businessWhName:'陆潇雷上海青浦仓',
    operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',
    start:'2027-01-01',end:'2027-01-31',remark:'P26DBG'
  });
  console.log('W70 resp:', JSON.stringify(r.resp).slice(0,300));
  if (r.row) { console.log('ok id',r.row.id); await L.del(call,[r.row.id]); }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
