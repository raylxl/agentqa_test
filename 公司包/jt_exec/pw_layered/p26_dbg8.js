const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // QRY-02: 造数 row=null 是哪条？重放 a/b/c 的造数看 resp
  const TS = Date.now().toString().slice(-5);
  const nm = `P26DBG02${TS}`;
  const mk = (n,o)=> L.mkQuote(call,n,Object.assign({costCode:'W80',settFlow:360,specialAttributes:null,customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',operateWhCode:'ZTOXA001',operateWhName:'西安直营仓'},o));
  const wFut = ['2027-06-01','2027-06-10'];
  const r1 = await mk(nm+'A',{start:wFut[0],end:wFut[1]});
  console.log('A(un):', r1.row? r1.row.id : JSON.stringify(r1.resp).slice(0,200));
  const r2 = await mk(nm+'B',{costCode:'W70',settFlow:370,customerCode:'Q20261107002',customerName:'陆潇雷上海青浦仓客户三',businessWhCode:'L230302',businessWhName:'陆潇雷上海青浦仓',start:'2026-12-05',end:'2026-12-25'});
  console.log('B(ing):', r2.row? r2.row.id : JSON.stringify(r2.resp).slice(0,200));
  const r3 = await mk(nm+'C',{costCode:'W70',settFlow:370,specialAttributes:'1',customerCode:'Q20261107011',customerName:'陆潇雷上海金山仓客户三',businessWhCode:'L230304',businessWhName:'陆潇雷上海金山仓',start:'2027-07-01',end:'2027-07-10'});
  console.log('C(exp):', r3.row? r3.row.id : JSON.stringify(r3.resp).slice(0,200));
  for (const r of [r1,r2,r3]) if (r.row) { await L.audit(call,[r.row.id],1); await L.sleep(600); }
  // 查字段名
  for (const r of [r1,r2,r3]) if (r.row) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail',{id:r.row.id});
    const x=d.data||{};
    console.log('detail keys sample:', Object.keys(x).filter(k=>/eff|status|state/i.test(k)).join(','), '| eff=', x.efficientStatus, '|null=' , JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k])=>/eff/i.test(k)))));
  }
  for (const r of [r1,r2,r3]) if (r.row) { await L.audit(call,[r.row.id],2); await L.sleep(500); await L.del(call,[r.row.id]); }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
