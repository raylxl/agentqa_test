const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // QRY-07 为什么查不到：用 startDate/endDate 查 2027-03 的区间，看接口参数名对不对
  const q = await L.qry(call, { page:1, pageSize: 5, quoteName: 'P26Q8区间07' });
  console.log('name query:', JSON.stringify(q).slice(0,250));
  // 试不同参数名
  for (const k of ['startDate','endDate','effectiveStartDate','effectiveEndDate','beginDate','endDateRange']) {
    const qq = await L.qry(call, { page:1, pageSize:3, startDate:'2027-03-15', endDate:'2027-04-15' });
    console.log(k, '=> total', qq.data && qq.data.total);
    break;
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
