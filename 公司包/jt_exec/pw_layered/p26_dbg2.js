const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 为什么 QRY-02 造数 row=null？看 resp
  const TS = Date.now().toString().slice(-5);
  const nm = `P26DBG2${TS}A`;
  const r = await L.mkQuote(call, nm, {
    costCode:'W80',settFlow:360,specialAttributes:null,
    customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',
    businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',
    operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',
    start:'2027-01-05',end:'2027-01-25',remark:'P26DBG2'
  });
  console.log('resp:', JSON.stringify(r.resp).slice(0,300));
  console.log('has row:', !!r.row, r.row && r.row.id);
  if (r.row) await L.del(call,[r.row.id]);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
