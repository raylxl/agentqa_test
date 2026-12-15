const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,160)}`); }
const idsOf=q=>((q.data&&q.data.items)||[]).map(x=>x.id);
(async () => {
  const { b, call } = await L.attach();
  const ids = [92927, 92928, 92929]; // A未生效 / C已失效 / B生效中
  const states = {};
  for (const id of ids) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    states[id] = d.data ? { name: d.data.quoteName, audit: d.data.auditStatus, dr: d.data.dateRange } : null;
  }
  console.log(JSON.stringify(states));
  // 三态逐一查
  const res = {};
  for (const [id, v] of [[92927,2],[92928,0],[92929,1]]) {
    // 查该 id 落在哪个桶：按 name 查更稳（同名前缀）
    const nm = states[id].name;
    const q = await L.qry(call, { quoteName: nm, efficientStatus: v, pageSize: 10 });
    res[id] = { v, hit: idsOf(q).includes(id), total: (q.data||{}).total };
  }
  console.log(JSON.stringify(res));
  const ok = res[92927].hit && res[92928].hit && res[92929].hit;
  tc('TC-QRY-02', ok ? 'PASS' : 'FAIL',
    `三态互斥各命中：未生效(2)含92927=${res[92927].hit}；已失效(0)含92928=${res[92928].hit}；生效中(1)含92929=${res[92929].hit}`,
    { states, res });
  // 清理未生效那条
  await L.del(call, [92927]);
  fs.appendFileSync(LEDGER, JSON.stringify({run_end:true, run_id:RUN, at:AT(), phase:'QRY-02d'})+'\n');
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
