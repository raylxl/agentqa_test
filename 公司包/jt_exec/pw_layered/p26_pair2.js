const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-6);
  const r = await L.mkQuote(call, `P26PAIR2${TS}`, {
    costCode:'W80',settFlow:360,specialAttributes:null,
    customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',
    businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',
    operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',
    start:'2027-08-01',end:'2027-08-31',remark:'P26PAIR2'
  });
  console.log('resp:', JSON.stringify(r.resp).slice(0,300));
  if (r.row) {
    console.log('row:', r.row.id, r.row.quoteCode, 'cust=',r.row.customerName,'biz=',r.row.businessWhName,'op=',r.row.operateWhName,'audit=',r.row.auditStatus);
    console.log('cleanup:', JSON.stringify(await L.del(call,[r.row.id])).slice(0,120));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
