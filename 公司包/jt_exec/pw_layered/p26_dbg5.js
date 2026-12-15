const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 重新造一条 2027-03 的，立即测试区间查询
  const TS = Date.now().toString().slice(-5);
  const nm = `P26DBG07${TS}`;
  const a = await L.mkQuote(call, nm, {
    costCode:'W80',settFlow:360,specialAttributes:null,
    customerCode:'Q20261107011',customerName:'陆潇雷上海金山仓客户三',
    businessWhCode:'L230304',businessWhName:'陆潇雷上海金山仓',
    operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',
    start:'2027-03-01',end:'2027-03-31',remark:'P26DBG07'});
  console.log('made:', a.row ? a.row.id+' '+a.row.dateRange : JSON.stringify(a.resp).slice(0,150));
  if (a.row) {
    for (const [s,e] of [['2027-03-15','2027-04-15'],['2027-04-01','2027-04-30'],['2027-03-31','2027-03-31']]) {
      const q = await L.qry(call, { quoteName: nm, startDate:s, endDate:e, pageSize:50 });
      console.log(s,e,'=> total', (q.data||{}).total, 'items', ((q.data||{}).items||[]).length);
    }
    await L.del(call,[a.row.id]);
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
