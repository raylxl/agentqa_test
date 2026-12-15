const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-6);
  // 试：CE2EMWVI5SX8 + ZTOCD001(成都直营仓) — R11 ADD-01 曾成功
  for (const [cust, biz] of [['CE2EMWVI5SX8','ZTOCD001'],['CE2EMWVI5SX8','ZTOXA001'],['Q20261107002','L230302'],['Q20261107011','L230304']]) {
    const nm = `P26PAIR${TS}${cust.slice(-3)}`;
    const r = await L.mkQuote(call, nm, {costCode:'W80',settFlow:360,specialAttributes:null,customerCode:cust,businessWhCode:biz,operateWhCode:'ZTOXA001',start:'2027-08-01',end:'2027-08-31',remark:'P26PAIR'});
    const ok = r.resp && r.resp.code==='200';
    console.log(cust,'+',biz,'=>', ok?'OK id='+r.resp.data : (r.resp.statusCode||'')+' '+r.resp.message);
    if (r.row) { await L.del(call,[r.row.id]); }
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
