const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const nm = `P26DBG07b${TS}`;
  const a = await L.mkQuote(call, nm, {
    costCode:'W80',settFlow:360,specialAttributes:null,
    customerCode:'Q20261107011',customerName:'陆潇雷上海金山仓客户三',
    businessWhCode:'L230304',businessWhName:'陆潇雷上海金山仓',
    operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',
    start:'2027-03-01',end:'2027-03-31',remark:'P26DBG07'});
  console.log('made:', a.row ? a.row.id : JSON.stringify(a.resp).slice(0,120));
  if (a.row) {
    const ms = d => new Date(d+'T00:00:00').getTime();
    for (const [s,e] of [['2027-03-15','2027-04-15'],['2027-04-01','2027-04-30'],['2027-03-31','2027-03-31']]) {
      const q = await L.qry(call, { quoteName: nm, startDate: ms(s), endDate: ms(e)+86399000, pageSize:50 });
      console.log(s,e,'=> total', (q.data||{}).total, 'hit', ((q.data||{}).items||[]).some(x=>x.id===a.row.id));
    }
    await L.del(call,[a.row.id]);
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
