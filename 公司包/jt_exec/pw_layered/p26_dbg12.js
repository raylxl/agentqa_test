const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const D0=24*3600*1000, fmt=d=>d.toISOString().slice(0,10), fmtT=n=>fmt(new Date(new Date('2026-12-15T00:00:00').getTime()+n*D0));
  const TS=Date.now().toString().slice(-5);
  const nm=`P26DBGEFF2${TS}`;
  const mk=(n,o)=>L.mkQuote(call,n,Object.assign({costCode:'W80',settFlow:360,specialAttributes:null,customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',operateWhCode:'ZTOXA001',operateWhName:'西安直营仓'},o));
  const bb=await mk(nm+'B',{start:fmtT(-10),end:fmtT(10),specialAttributes:'1'});
  console.log('B:', bb.row? bb.row.id : JSON.stringify(bb.resp).slice(0,200));
  const cc=await mk(nm+'C',{start:fmtT(-60),end:fmtT(-50)});
  console.log('C:', cc.row? cc.row.id : JSON.stringify(cc.resp).slice(0,200));
  for (const r of [bb.row,cc.row]) if(r){ await L.audit(call,[r.id],1); await L.sleep(600); }
  for (const v of [0,1,2]) {
    const q = await L.qry(call, { quoteName: nm, efficientStatus: v, pageSize: 50 });
    console.log('efficientStatus='+v, '=> total', (q.data||{}).total, 'ids', ((q.data||{}).items||[]).map(x=>x.id).join(','));
  }
  for (const r of [bb.row,cc.row]) if(r){ await L.audit(call,[r.id],2); await L.sleep(400); }
  await L.del(call, [bb.row,cc.row].filter(Boolean).map(r=>r.id));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
