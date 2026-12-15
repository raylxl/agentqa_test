const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,160)}`); }
const A = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const CUSTC = { code: 'Q20261107011', name: '陆潇雷上海金山仓客户三' };
const BIZ = { code: 'ZTOCD001', name: '成都直营仓' };
const BIZ3 = { code: 'L230304', name: '陆潇雷上海金山仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0));
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const nA = `P26批量05A3${TS}`, nB = `P26批量05B3${TS}`;
  let aId=null, bId=null;
  try {
    // 先清掉上一轮残留的未审核 A 行（P26批量05A2 前缀，未审核可删）
    const old = await L.qry(call, { quoteName: 'P26批量05A2', pageSize: 50 });
    const oldItems = (old.data && old.data.items) || [];
    const delIds = oldItems.filter(x => x.auditStatus === 0 || x.auditStatus === '0').map(x => x.id);
    if (delIds.length) { const r0 = await L.del(call, delIds); console.log('清理残留:', delIds.join(','), r0.statusCode || r0.code, r0.message || ''); }
    await L.sleep(400);

    // A：未审核 未来窗，客户A + 仓1 + 特空（唯一键：避开已占用窗 day(110)+ 冲突 → 用 day(150)~day(160)）
    const a = await L.mkQuote(call, nA, { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(150),end:day(160) });
    console.log('A:', a.row? `id=${a.row.id}` : JSON.stringify(a.resp).slice(0,120));
    if (a.row) aId = a.row.id;
    // B：已审核 生效中，客户C + 仓3 + 特'贴单即发'（全新键）
    const bb = await L.mkQuote(call, nB, { costCode:'W80',settFlow:360,specialAttributes:'贴单即发',customerCode:CUSTC.code,customerName:CUSTC.name,businessWhCode:BIZ3.code,businessWhName:BIZ3.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(1),end:day(30) });
    console.log('B:', bb.row? `id=${bb.row.id}` : JSON.stringify(bb.resp).slice(0,120));
    if (bb.row) bId = bb.row.id;
    if (!aId || !bId) throw new Error('造数失败');
    const ar = await L.audit(call, [bId], 1); await L.sleep(900);
    console.log('审核B:', ar.statusCode || ar.code, ar.message || '');
    const dr = await L.del(call, [aId, bId]);
    const qa = await L.qry(call, { quoteName: nA, pageSize: 5 });
    const qb = await L.qry(call, { quoteName: nB, pageSize: 5 });
    const aStill = ((qa.data && qa.data.items) || []).length;
    const bStill = ((qb.data && qb.data.items) || []).length;
    const aAudit = ((qa.data && qa.data.items) || [])[0]?.auditStatus;
    const bAudit = ((qb.data && qb.data.items) || [])[0]?.auditStatus;
    const failed = dr.statusCode === 'DEF001' || /不允许删除/.test(dr.message || '');
    const msgHasItem = /PTF|不允许删除|不可|05B/.test(dr.message || '');
    const ok = failed && msgHasItem && aStill === 1 && bStill === 1 && (aAudit===0||aAudit==='0') && (bAudit===1||bAudit==='1');
    tc('TC-DEL-05', ok ? 'PASS' : 'FAIL',
      `混勾批删(未审核A+已审核生效B)→整批失败=${failed}；提示="${(dr.message||'').slice(0,50)}"；A仍在=${aStill}(应1,auth=${aAudit}) B仍在=${bStill}(应1,auth=${bAudit})`,
      { resp: dr, aStill, bStill, aAudit, bAudit, aId, bId, nA, nB });
    if (aId) await L.del(call, [aId]);
  } catch (e) {
    tc('TC-DEL-05', 'FAIL', '异常: ' + e.message.slice(0, 140), { err: e.message, aId, bId });
    if (aId) { try { await L.del(call, [aId]); } catch(_){} }
  }
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'DEL05' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
