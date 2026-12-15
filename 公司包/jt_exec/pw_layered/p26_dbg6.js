const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 看返回结构
  const q = await L.qry(call, { quoteName: 'P26', startDate:'2027-03-15', endDate:'2027-04-15', pageSize:5 });
  console.log(JSON.stringify(q).slice(0,500));
  // 不带 quoteName
  const q2 = await L.qry(call, { startDate:'2027-03-15', endDate:'2027-04-15', pageSize:5 });
  console.log('no name:', JSON.stringify(q2).slice(0,400));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
