/**
 * p26_qry2b.js — QRY-02 生效三态（v3：用唯一键规避残留；efficientStatus 走请求参数）
 */
const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o) { fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: AT(), run_id: RUN, channel: 'api', detail, evidence });
  console.log(`[${status}] ${id} — ${detail.slice(0, 140)}`);
}
const fmt = d => d.toISOString().slice(0, 10);
const D0 = 24 * 3600 * 1000;
const today = new Date('2026-12-15T00:00:00');
const day = n => fmt(new Date(today.getTime() + n * D0));
const idsOf = q => ((q.data && q.data.items) || []).map(x => x.id);

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const made = [];
  const nm = `P26Q8生效02Z${TS}`;   // Z 后缀：全新前缀，避开所有残留
  // 三态：未生效(未来窗) / 生效中(覆盖今天) / 已失效(过去窗)
  // 键：A=客户A+仓1+特空 / B=客户A+仓1+特'1' / C=客户C+仓3+特空
  const a = await L.mkQuote(call, nm + 'A', { costCode: 'W80', settFlow: 360, specialAttributes: null, customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172', businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓', start: day(75), end: day(85) });
  const bb = await L.mkQuote(call, nm + 'B', { costCode: 'W80', settFlow: 360, specialAttributes: '1', customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172', businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓', start: day(-10), end: day(10) });
  const cc = await L.mkQuote(call, nm + 'C', { costCode: 'W80', settFlow: 360, specialAttributes: null, customerCode: 'Q20261107011', customerName: '陆潇雷上海金山仓客户三', businessWhCode: 'L230304', businessWhName: '陆潇雷上海金山仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓', start: day(-90), end: day(-80) });
  [a, bb, cc].forEach(r => r.row && made.push(r.row.id));
  console.log('made:', [a, bb, cc].map(r => r.row ? r.row.id : JSON.stringify(r.resp).slice(0, 100)).join(' | '));
  for (const r of [a.row, bb.row, cc.row]) if (r) { await L.audit(call, [r.id], 1); await L.sleep(700); }
  const idA = a.row && a.row.id, idB = bb.row && bb.row.id, idC = cc.row && cc.row.id;
  // 三态用 efficientStatus 0/1/2 查（实测：2=未生效 1=生效中 0=已失效）
  const hits = {};
  for (const v of [0, 1, 2]) {
    const q = await L.qry(call, { quoteName: nm, efficientStatus: v, pageSize: 50 });
    hits[v] = { total: (q.data || {}).total, ids: idsOf(q) };
  }
  console.log('hits:', JSON.stringify(hits));
  // 判定：0=已失效应含 idC；1=生效中应含 idB；2=未生效应含 idA
  const okC = hits[0].ids.includes(idC);
  const okB = hits[1].ids.includes(idB);
  const okA = hits[2].ids.includes(idA);
  const ok = okA && okB && okC && hits[0].ids.length === 1 && hits[1].ids.length === 1 && hits[2].ids.length === 1;
  tc('TC-QRY-02', ok ? 'PASS' : 'FAIL',
    `三态互斥：未生效(2)含A=${okA}[${hits[2].ids}];生效中(1)含B=${okB}[${hits[1].ids}];已失效(0)含C=${okC}[${hits[0].ids}]`,
    { enum: { 未生效: 2, 生效中: 1, 已失效: 0 }, hits, want: { idA, idB, idC } });
  // 清理：未生效行（idA）可删；已生效两条删不掉（环境限制，留痕）
  if (idA) await L.del(call, [idA]);
  console.log('残留不可删(已审核已生效):', [idB, idC].join(','));
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'QRY-02' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
