const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,160)}`); }
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0));
const idsOf=q=>((q.data&&q.data.items)||[]).map(x=>x.id);
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  // 重造 未生效 行
  const nm = `P26Q8生效02X${TS}`;
  const a = await L.mkQuote(call, nm, { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',start:day(95),end:day(105)});
  console.log('A(new):', a.row? a.row.id : JSON.stringify(a.resp).slice(0,150));
  if (!a.row) { await b.close(); return; }
  await L.audit(call,[a.row.id],1); await L.sleep(700);
  const ids = [a.row.id, 92928, 92929];
  const res = {};
  for (const [id, v] of [[a.row.id,2],[92928,0],[92929,1]]) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    const nmx = d.data && d.data.quoteName;
    const q = await L.qry(call, { quoteName: nmx, efficientStatus: v, pageSize: 10 });
    res[id] = { v, hit: idsOf(q).includes(id), total: (q.data||{}).total };
  }
  const ok = res[a.row.id].hit && res[92928].hit && res[92929].hit;
  tc('TC-QRY-02', ok ? 'PASS' : 'FAIL',
    `三态互斥：未生效(2)含${a.row.id}=${res[a.row.id].hit}；已失效(0)含92928=${res[92928].hit}；生效中(1)含92929=${res[92929].hit}`,
    { res, rows: { un: a.row.id, ing: 92929, exp: 92928 } });
  await L.del(call, [a.row.id]);
  fs.appendFileSync(LEDGER, JSON.stringify({run_end:true, run_id:RUN, at:AT(), phase:'QRY-02e'})+'\n');
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
