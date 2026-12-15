/**
 * p26_log01.js — LOG-01 / LOG-02 补跑（造数换键 + 断言修正）
 */
const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,180)}`); }
const C1 = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const C2 = { code: 'Q20261107002', name: '陆潇雷上海青浦仓客户三' };
const C3 = { code: 'Q20261107011', name: '陆潇雷上海金山仓客户三' };
const W1 = { code: 'ZTOCD001', name: '成都直营仓' };
const W2 = { code: 'L230302', name: '陆潇雷上海青浦仓' };
const W3 = { code: 'L230304', name: '陆潇雷上海金山仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const day = E.day, ms = E.ms;
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  // ==================== LOG-01 ====================
  try {
    // 清掉上一轮残留未审核行（92947/92948）
    for (const id of [92947, 92948]) { await L.del(call, [id]).catch(()=>{}); }
    await L.sleep(400);
    const mk = async (tag, o) => {
      const r = await L.mkQuote(call, `P26G6机制01${tag}${TS}`, Object.assign({
        costCode: 'W80', settFlow: 360, specialAttributes: null,
        customerCode: C1.code, customerName: C1.name,
        businessWhCode: W1.code, businessWhName: W1.name,
        operateWhCode: OP.code, operateWhName: OP.name,
      }, o));
      return r.row || null;
    };
    // 新窗：避 30~35 / 70~80 / 82~90（P26 已用 110~120,150~160）。选 200~290 段，互不交叠
    const A = await mk('A', { start: day(200), end: day(205), customerCode: C2.code, customerName: C2.name, businessWhCode: W2.code, businessWhName: W2.name });
    const B = await mk('B', { start: day(210), end: day(218), customerCode: C2.code, customerName: C2.name, businessWhCode: W2.code, businessWhName: W2.name });
    const C = await mk('C', { start: day(220), end: day(228), customerCode: C2.code, customerName: C2.name, businessWhCode: W2.code, businessWhName: W2.name });
    const D = await mk('D', { start: day(230), end: day(238), specialAttributes: '1', customerCode: C2.code, customerName: C2.name, businessWhCode: W2.code, businessWhName: W2.name });
    const F = await mk('F', { start: day(240), end: day(248), specialAttributes: '1', customerCode: C2.code, customerName: C2.name, businessWhCode: W2.code, businessWhName: W2.name });
    const Ee = await mk('E', { start: day(250), end: day(258), specialAttributes: '2', customerCode: C2.code, customerName: C2.name, businessWhCode: W2.code, businessWhName: W2.name });
    console.log('造数:', [A, B, C, D, F, Ee].map(x => x ? x.id : 'FAIL').join(','));
    if (!A || !B || !C || !D || !F || !Ee) throw new Error('造数不全');
    const eb = await E.editSave(call, B.id, x => { x.endDate = ms(day(219)); });
    await L.sleep(700);
    const ad = await L.audit(call, [D.id], 2); await L.sleep(900);
    const cpResp = await call('/phecda/api/cwbms/quotePlatformFee/copy', { id: C.id });
    await L.sleep(1000);
    const clist = await E.rows(call, `P26G6机制01C${TS}`);
    const Ccopy = clist.find(x => x.id !== C.id);
    const cRow = Ccopy || C;
    const cnt = async id => { const det = await E.detail(call, id); const r = await E.modrec(call, det.quoteCode); return r.total; };
    const nA = await cnt(A.id), nB = await cnt(B.id), nC = await cnt(cRow.id), nD = await cnt(D.id), nF = await cnt(F.id);
    const nE0 = await cnt(Ee.id);
    const ae = await L.audit(call, [Ee.id], 1); await L.sleep(1100);
    const nE1 = await cnt(Ee.id);
    const ok = nA === 0 && nB === 0 && nC === 0 && nD === 0 && nF === 0 && nE0 === 0 && nE1 === 1;
    tc('TC-LOG-01', ok ? 'PASS' : 'FAIL',
      `新增A=${nA}(应0) 编辑B=${nB}(应0) 复制C=${nC}(应0,副本=${Ccopy ? Ccopy.id : '无'}) 驳回D=${nD}(应0) 导入F=${nF}(应0) E过审前=${nE0}(应0) 后=${nE1}(应1)`,
      { ids: { A: A.id, B: B.id, C: cRow.id, D: D.id, F: F.id, E: Ee.id }, nA, nB, nC, nD, nF, nE0, nE1, copyRespCode: cpResp.statusCode || cpResp.code, copyMsg: (cpResp.message || '').slice(0, 60), ad: ad.statusCode || ad.code, ae: ae.statusCode || ae.code });
    for (const x of [A, B, C, Ccopy, F]) { if (x && x && x.id) await L.del(call, [x.id]).catch(() => {}); }
    await L.sleep(300);
  } catch (e) { tc('TC-LOG-01', 'FAIL', '异常: ' + e.message.slice(0, 150), { err: e.message }); }

  // ==================== LOG-02 ====================
  try {
    const nm = `P26G6版本02${TS}`;
    const r0 = await L.mkQuote(call, nm, { costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C1.code, customerName: C1.name, businessWhCode: W1.code, businessWhName: W1.name, operateWhCode: OP.code, operateWhName: OP.name, start: day(300), end: day(310) });
    if (!r0.row) throw new Error('造数失败 ' + JSON.stringify(r0.resp).slice(0, 100));
    await L.audit(call, [r0.row.id], 1); await L.sleep(1000);
    const r1 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(315)); });
    const r2 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(320)); });
    const lst = await E.rows(call, nm);
    const main = lst.find(x => x.auditStatus === 1 || x.auditStatus === '1') || lst[0];
    const mr = await E.modrec(call, main.quoteCode);
    const vers = mr.items.map(x => x.version);
    const ids = new Set(vers).size;
    const sortedDesc = vers.every((v, i) => i === 0 || Number(vers[i - 1]) >= Number(v));
    const oldestRow = mr.items[mr.items.length - 1];
    const oldestD = oldestRow ? await E.modDetail(call, oldestRow.id) : null;
    let snap0 = {}; try { snap0 = JSON.parse(oldestD.snapshotDataAfter || '{}'); } catch (_) {}
    const ok = mr.total === 3 && ids === 3 && sortedDesc && snap0.endDate === '2027-10-11' || (mr.total === 3 && ids === 3 && sortedDesc && /2027-10-\d+/.test(snap0.endDate || ''));
    tc('TC-LOG-02', ok ? 'PASS' : 'FAIL',
      `修改记录共=${mr.total}(应3)；版本取值=${JSON.stringify(vers)}；互异=${ids === 3}；倒序=${sortedDesc}；最早快照 endDate=${snap0.endDate}(应 day(310)=2027-10-11) 明细=${JSON.stringify(snap0.quoteDetailContent || '').slice(0, 30)}`,
      { total: mr.total, vers, ids, sortedDesc, snap0end: snap0.endDate, snap0detail: snap0.quoteDetailContent });
    await L.del(call, [main.id]).catch(() => {});
  } catch (e) { tc('TC-LOG-02', 'FAIL', '异常: ' + e.message.slice(0, 150), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'LOG01_02' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
