const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
(async () => {
  const { b, call } = await L.attach();
  for (const code of ['PTF091368','PTF091369']) {
    const q = await L.qry(call, { quoteCode: code, pageSize: 5 });
    for (const it of (q.data.items||[])) {
      const det = await E.detail(call, it.id);
      console.log(code, 'id=', it.id, 'auditStatus=', it.auditStatus, 'start=', det.startDate, 'end=', det.endDate, 'createBy=', det.createBy);
    }
  }
  // 尝试删除 92166/92165（如果是未审核可删）
  for (const id of [92166, 92165]) {
    const r = await L.del(call, [id]);
    console.log('del', id, JSON.stringify(r).slice(0, 150));
  }
  await L.sleep(600);
  // 再试探造数
  const TS = Date.now().toString().slice(-5);
  const r2 = await L.mkQuote(call, `P26必填校验A1${TS}z`, { costCode:'W80', settFlow:360, specialAttributes:null, customerCode:null, customerName:null, businessWhCode:null, businessWhName:null, operateWhCode:null, operateWhName:null, partnerCode:null, start: E.day(450), end: E.day(452), detail:[{unitPrice:12.3456,beginValue:0,endValue:100.5,minPrice:null,maxPrice:null,detailModel:'TIER',orderIndex:1}] });
  console.log('retry:', JSON.stringify(r2.resp).slice(0, 150), r2.row ? 'id='+r2.row.id : '');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
