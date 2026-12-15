const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-6);
  const nm = `P26SMOKE${TS}`;
  const r = await L.mkQuote(call, nm, {
    costCode: 'W80', settFlow: 360, specialAttributes: null,
    customerCode: 'CE2EMWVI5SX8', businessWhCode: 'ZTOCD001', operateWhCode: 'ZTOXA001',
    start: '2027-08-01', end: '2027-08-31', remark: 'P26SMOKE',
  });
  console.log('resp:', JSON.stringify(r.resp).slice(0, 300));
  if (r.row) console.log('row:', r.row.id, r.row.quoteCode, r.row.quoteName, 'audit=', r.row.auditStatus, 'cust=', r.row.customerName, 'biz=', r.row.businessWhName, 'op=', r.row.operateWhName);
  if (r.row) { const d = await L.del(call, [r.row.id]); console.log('cleanup:', JSON.stringify(d).slice(0,150)); }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
