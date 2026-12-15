const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,140)}`); }
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0));
const idsOf=q=>((q.data&&q.data.items)||[]).map(x=>x.id);
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  // B 行：生效中（覆盖今天）。换键：客户 B + 仓2 + 特'1' + W80/360
  const nm = `P26Q8生效02Y${TS}`;
  // 先确认有哪些键可用：直接试造 B，若撞就换
  // 用 客户 B (Q20261107002) + 仓2 (L230302) + 特'1'
  const b1 = await L.mkQuote(call, nm, { costCode:'W80',settFlow:360,specialAttributes:'1',customerCode:'Q20261107002',customerName:'陆潇雷上海青浦仓客户三',businessWhCode:'L230302',businessWhName:'陆潇雷上海青浦仓',operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',start:day(-10),end:day(10)});
  console.log('B try:', b1.row? b1.row.id : JSON.stringify(b1.resp).slice(0,150));
  if (b1.row) {
    await L.audit(call,[b1.row.id],1); await L.sleep(700);
    const q = await L.qry(call,{quoteName:nm, efficientStatus:1, pageSize:50});
    console.log('effectiveStatus=1:', JSON.stringify(q.data).slice(0,300));
  }
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
