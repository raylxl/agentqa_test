/**
 * B5 对照修正（R3 重做）
 *
 * v1 的 R3 设计错误：造的 B3 是「已审核 + 未来生效」，按 Q7 属**可删域内**，
 * 两条都被删是正确行为，不能作为"delete 整批回滚"的证据。
 * 真正的不可删格 = 「已审核 × 生效中」（存量 313 条全部满足）。
 *
 * 本脚本：
 *   C1 delete 混勾 = [新造未审核(未来)] + [存量已审核&生效中]  → 应整批回滚
 *   C2 audit  混勾 = [新造未审核(未来)] + [存量已审核&生效中]  → 观察是否部分成功
 *      （与 C1 严格同构的对照：同一对象组合、同一"混入不可操作行"语义）
 *   C3 audit  单条对存量已审核&生效中 → 确认空操作基线
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const OUT = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TS = Date.now().toString().slice(-6);
const D = 24 * 3600 * 1000;

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);

  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: tt, authtoken: tt,
        PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc',
      },
      body: JSON.stringify(bb),
    });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });

  const detail = async id => { try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; } };
  const st = async id => (await detail(id))?.auditStatus ?? 'GONE';

  const org = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; } });
  console.log('机构:', org);
  if (org !== '总部') { console.error('非总部，中止'); process.exit(2); }

  // 找一条「已审核 + 生效中」的存量记录（不可删格）
  console.log('\n=== 找不可删格（已审核 × 生效中）===');
  let q, items = [];
  for (const ps of [200, 100, 50, 20]) {
    try {
      q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: ps }));
      if (q && q.data && Array.isArray(q.data.items)) { items = q.data.items; break; }
    } catch (e) { console.log(`  pageSize=${ps} 失败: ${e.message.slice(0, 60)}`); }
    await sleep(600);
  }
  console.log(`  取到 ${items.length} 条`);
  const now = Date.now();
  const locked = items.filter(r => r.auditStatus === 1 && r.startDate <= now);
  console.log(`  命中不可删格 ${locked.length} 条`);
  if (!locked.length) { console.error('无不可删格，中止'); process.exit(3); }
  const LK = locked[0];
  console.log(`  选用: id=${LK.id} ${LK.quoteCode} auditStatus=${LK.auditStatus} startDate=${new Date(LK.startDate).toISOString().slice(0, 10)}`);

  const tpl = await detail(LK.id);
  let seq = 0;
  const mk = async (tag) => {
    const s = Date.now() + (5400 + seq * 7) * D; seq++;
    const e = s + 5 * D;
    const r = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
      ...tpl, id: null, quoteCode: null, quoteName: `B5C_${tag}_${TS}`,
      auditStatus: 0, auditBy: null, auditTime: null,
      createBy: null, createTime: null, modifyBy: null, modifyTime: null,
      startDate: s, endDate: e,
      dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
      quoteDetailList: [{ ...(tpl.quoteDetailList || [])[0], id: null, quoteId: null, orderIndex: 1, beginValue: 0, endValue: 100.5, unitPrice: 12.3456, minPrice: null, maxPrice: null }],
    }));
    await sleep(1400);
    return { id: r.data, name: `B5C_${tag}_${TS}` };
  };

  const log = [];
  const created = [];

  // ===== C1: delete 混勾 [可删, 不可删] → 应整批回滚 =====
  console.log('\n=== C1 delete 混勾 [未审核可删] + [存量不可删] ===');
  const n1 = await mk('C1');
  created.push(n1);
  const c1Before = { N: await st(n1.id), LK: await st(LK.id) };
  console.log(`  新造 ${n1.id}(${c1Before.N}) + 存量 ${LK.id}(${c1Before.LK})`);
  const d1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [n1.id, LK.id] }));
  await sleep(2300);
  const c1After = { N: await st(n1.id), LK: await st(LK.id) };
  console.log(`  响应: code=${d1.code} statusCode=${d1.statusCode || '-'} msg=${String(d1.message || '').slice(0, 70)}`);
  console.log(`  结果: 新造 ${c1Before.N}→${c1After.N} | 存量 ${c1Before.LK}→${c1After.LK}`);
  console.log(`  ${c1After.N !== 'GONE' ? '✅ 整批回滚（可删项被连坐，符合 B13 结论）' : '⚠ 部分成功（可删项被删了）'}`);
  log.push({ case: 'C1_delete混勾', req: { deleteIds: [n1.id, LK.id] }, resp: d1, before: c1Before, after: c1After });

  // ===== C2: audit 混勾 [未审核可操作] + [已审核不可操作] → 严格同构对照 =====
  console.log('\n=== C2 audit 混勾 [未审核] + [存量已审核生效中]（与 C1 严格同构）===');
  const n2 = await mk('C2');
  created.push(n2);
  const c2Before = { N: await st(n2.id), LK: await st(LK.id) };
  console.log(`  新造 ${n2.id}(${c2Before.N}) + 存量 ${LK.id}(${c2Before.LK})`);
  const a2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [n2.id, LK.id] }));
  await sleep(2300);
  const c2After = { N: await st(n2.id), LK: await st(LK.id) };
  console.log(`  响应: code=${a2.code} msg=${String(a2.message || '').slice(0, 70)}`);
  console.log(`  结果: 新造 ${c2Before.N}→${c2After.N} | 存量 ${c2Before.LK}→${c2After.LK}`);
  const c2Partial = c2After.N !== c2Before.N;
  console.log(`  ${c2Partial ? '⚠⚠ 部分成功（未审核行被过审，已审核行未动）= 违反 Q7 整批失败' : '✅ 整批失败（全部未动，符合 Q7）'}`);
  log.push({ case: 'C2_audit混勾', req: { auditStatus: 1, auditIds: [n2.id, LK.id] }, resp: a2, before: c2Before, after: c2After, partial: c2Partial });

  // ===== C3: audit 单条对不可操作行 → 空操作基线 =====
  console.log('\n=== C3 audit 单条 [存量已审核生效中] → 空操作基线 ===');
  const a3 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [LK.id] }));
  await sleep(2000);
  const c3After = await st(LK.id);
  console.log(`  响应: code=${a3.code} msg=${String(a3.message || '').slice(0, 60)} | 状态 ${c1Before.LK}→${c3After}`);
  console.log(`  ${c3After === c1Before.LK ? '✅ 空操作（返回成功但状态不变）' : '⚠ 状态被改'}`);
  log.push({ case: 'C3_audit单条不可操作', req: { auditStatus: 1, auditIds: [LK.id] }, resp: a3, before: { LK: c1Before.LK }, after: { LK: c3After } });

  // ===== 清理（只删新造的，不碰存量）=====
  console.log('\n=== 清理 ===');
  const ids = created.filter(c => c && c.id).map(c => c.id);
  if (ids.length) {
    const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids }));
    console.log('  删除响应: code=', del.code, 'msg=', String(del.message || '').slice(0, 60));
    await sleep(2200);
  }
  const left = [];
  for (const id of ids) { const d = await detail(id).catch(() => null); if (d) left.push(id); }
  const lkFinal = await st(LK.id);
  console.log(left.length ? '  ⚠ 残留: ' + left.join(',') : `  ✅ 新造 ${ids.length} 条已清，存量 ${LK.id} 状态=${lkFinal}（应为原值）`);

  // ===== 汇总 =====
  console.log('\n=== 汇总（严格同构对照）===');
  const c1 = log.find(x => x.case === 'C1_delete混勾');
  const c2 = log.find(x => x.case === 'C2_audit混勾');
  console.log(`  C1 delete 混勾：新造项 ${c1.after.N === 'GONE' ? '被删（部分成功）' : '仍存在（整批回滚）'}`);
  console.log(`  C2 audit  混勾：未审核项 ${c2.partial ? '被过审（部分成功）' : '未动（整批失败）'}`);
  console.log(`  → 同语义下两操作行为${c1.after.N !== 'GONE' && c2.partial ? '**相反**' : '一致'}`);

  fs.writeFileSync(path.join(OUT, `B5_对照修正_${TS}.json`), JSON.stringify({
    at: new Date().toISOString(), ts: TS, org,
    lockedPick: { id: LK.id, quoteCode: LK.quoteCode, auditStatus: LK.auditStatus },
    log, created, leftover: left, lockedFinalStatus: lkFinal,
  }, null, 2));
  fs.writeFileSync('/tmp/pp_b5_c.json', JSON.stringify({ log }, null, 2));
  console.log('\n落盘:', `B5_对照修正_${TS}.json`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });
