/**
 * B5 补证 v2：精简聚焦「审核通过」混勾方向 + 2/2 复现
 *
 * 已得结论（B5_混勾补证_039831.json）：
 *   驳回方向 ids=[未审核A2, 已审核B] → A2 0→2（被驳回）、B 1→1（未动） = 部分成功
 *   违反 Q7「三个批量操作混勾统一=整批失败（全部未动）」
 *
 * 本脚本补：
 *   R1/R2 通过方向混勾 2 次复现（未审核A + 已审核B）
 *   R3 对照：delete 混勾同样组合 → 应整批回滚（证明同语义下 delete 是整批事务，audit 不是）
 *   R4 对照：全未审核两条 → audit 应全部成功（证明批量能力本身正常，排除"audit 根本不支持批量"）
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

  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20 }));
  const seed = (q1.data.items || []).find(r => r.costCode === 'W80' && r.settFlow === 360) || q1.data.items[0];
  const tpl = await detail(seed.id);

  let seq = 0;
  const mk = async (tag) => {
    const s = Date.now() + (5200 + seq * 7) * D; seq++;
    const e = s + 5 * D;
    const r = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
      ...tpl, id: null, quoteCode: null, quoteName: `B5V_${tag}_${TS}`,
      auditStatus: 0, auditBy: null, auditTime: null,
      createBy: null, createTime: null, modifyBy: null, modifyTime: null,
      startDate: s, endDate: e,
      dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
      quoteDetailList: [{ ...(tpl.quoteDetailList || [])[0], id: null, quoteId: null, orderIndex: 1, beginValue: 0, endValue: 100.5, unitPrice: 12.3456, minPrice: null, maxPrice: null }],
    }));
    await sleep(1400);
    return { id: r.data, name: `B5V_${tag}_${TS}` };
  };

  const log = [];
  const created = [];

  // ===== R1 / R2：通过方向混勾，两次独立复现 =====
  for (const round of ['R1', 'R2']) {
    console.log(`\n=== ${round} 通过方向混勾（未审核A + 已审核B）===`);
    const A = await mk(`${round}A`); const Bx = await mk(`${round}B`);
    created.push(A, Bx);
    // 先把 B 审核通过
    const rb = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [Bx.id] }));
    await sleep(1800);
    const before = { A: await st(A.id), B: await st(Bx.id) };
    console.log(`  A=${A.id}  A.auditStatus=${before.A} | B=${Bx.id}  B.auditStatus=${before.B} | B审核 resp=${rb.code}`);
    if (before.A !== 0 || before.B !== 1) { console.log('  ⚠ 前置不成立，跳过'); log.push({ round, precheck_fail: before }); continue; }

    const mix = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [A.id, Bx.id] }));
    console.log(`  混勾 audit 响应: code=${mix.code} msg=${String(mix.message || '').slice(0, 80)}`);
    await sleep(2200);
    const after = { A: await st(A.id), B: await st(Bx.id) };
    const moved = after.A !== before.A;
    console.log(`  结果: A ${before.A}→${after.A} ${moved ? '⚠ 被过审（部分成功）' : '未动'} | B ${before.B}→${after.B}`);
    log.push({ round, req: { auditStatus: 1, auditIds: [A.id, Bx.id] }, resp: mix, before, after, partialSuccess: moved });
  }

  // ===== R3：delete 混勾对照（同组合语义）=====
  console.log('\n=== R3 对照：delete 混勾同语义 ===');
  const A3 = await mk('R3A'); const B3 = await mk('R3B');
  created.push(A3, B3);
  await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [B3.id] });
  await sleep(1800);
  const b3Before = { A: await st(A3.id), B: await st(B3.id) };
  console.log(`  A3=${A3.id}(${b3Before.A}) B3=${B3.id}(${b3Before.B})`);
  const del3 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [A3.id, B3.id] }));
  await sleep(2200);
  const b3After = { A: await st(A3.id), B: await st(B3.id) };
  console.log(`  delete 混勾响应: code=${del3.code} msg=${String(del3.message || '').slice(0, 80)}`);
  console.log(`  结果: A3 ${b3Before.A}→${b3After.A} | B3 ${b3Before.B}→${b3After.B}  ${b3After.A !== 'GONE' ? '（整批回滚）' : '（被删）'}`);
  log.push({ round: 'R3_delete对照', req: { deleteIds: [A3.id, B3.id] }, resp: del3, before: b3Before, after: b3After });

  // ===== R4：全未审核两条 → 应全部成功（排除"不支持批量"）=====
  console.log('\n=== R4 对照：全未审核两条 audit ===');
  const A4 = await mk('R4A'); const B4 = await mk('R4B');
  created.push(A4, B4);
  const b4Before = { A: await st(A4.id), B: await st(B4.id) };
  console.log(`  A4=${A4.id}(${b4Before.A}) B4=${B4.id}(${b4Before.B})`);
  const au4 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [A4.id, B4.id] }));
  await sleep(2200);
  const b4After = { A: await st(A4.id), B: await st(B4.id) };
  console.log(`  响应: code=${au4.code} msg=${String(au4.message || '').slice(0, 60)}`);
  console.log(`  结果: A4 ${b4Before.A}→${b4After.A} | B4 ${b4Before.B}→${b4After.B}  ${b4After.A === 1 && b4After.B === 1 ? '✅ 全部成功（批量能力正常）' : '⚠ 异常'}`);
  log.push({ round: 'R4_全未审核对照', req: { auditStatus: 1, auditIds: [A4.id, B4.id] }, resp: au4, before: b4Before, after: b4After });

  // ===== 清理 =====
  console.log('\n=== 清理 ===');
  const ids = created.filter(c => c && c.id).map(c => c.id);
  const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids }));
  console.log('  删除响应: code=', del.code, 'msg=', String(del.message || '').slice(0, 60));
  await sleep(2500);
  const left = [];
  for (const id of ids) { const d = await detail(id).catch(() => null); if (d) left.push(id); }
  console.log(left.length ? '  ⚠ 残留: ' + left.join(',') : `  ✅ ${ids.length} 条全部清理`);

  // ===== 判定汇总 =====
  console.log('\n=== 判定汇总 ===');
  const passes = log.filter(x => x.round === 'R1' || x.round === 'R2');
  const partial = passes.filter(x => x.partialSuccess).length;
  console.log(`  通过方向混勾：${passes.length} 次执行，${partial} 次出现未审核行被过审 → ${partial}/${passes.length} 复现`);
  const r3 = log.find(x => x.round === 'R3_delete对照');
  console.log(`  delete 混勾：A3 ${r3?.after.A} B3 ${r3?.after.B} → ${r3?.after.A !== 'GONE' ? '整批回滚（符合 Q7）' : '未回滚'}`);
  const r4 = log.find(x => x.round === 'R4_全未审核对照');
  console.log(`  audit 全未审核：A4 ${r4?.after.A} B4 ${r4?.after.B} → ${r4?.after.A === 1 && r4?.after.B === 1 ? '全部成功（批量能力正常）' : '异常'}`);

  fs.writeFileSync(path.join(OUT, `B5_混勾定性_${TS}.json`), JSON.stringify({
    at: new Date().toISOString(), ts: TS, org, log, created, leftover: left,
  }, null, 2));
  fs.writeFileSync('/tmp/pp_b5_v2.json', JSON.stringify({ log }, null, 2));
  console.log('\n落盘:', `B5_混勾定性_${TS}.json`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });
