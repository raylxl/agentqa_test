/**
 * 平台价格 · 存量全清 v2（二分拆批）
 *
 * v1 教训：「选中的报价不允许删除」是整批事务——批内 1 条受限则 50 条全回滚。
 *          故失败批必须二分拆开，才能把可删的删干净、把真受限的单独列出。
 *
 * 纪律：
 *   1. 机构态必须=总部，每轮顶层批次前复核
 *   2. 二分递归：整批成功→全删；整批失败→拆半重试；单条失败→记入 blocked
 *   3. 删后重新全量抓取复核，输出残留清单 + 受限清单
 *
 * 用法：node pp_cleanup_all_v2.js --commit
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const COMMIT = process.argv.includes('--commit');
const OUT_DIR = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence/存量快照_清理前';
const STAMP = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function call(page, p, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b),
    });
    return await r.text();
  }, { u: GW + p, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
async function orgNow(page, token) {
  try {
    const j = JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, token));
    return (j.data && (j.data.currentOrgName || (j.data.currentOrg && j.data.currentOrg.name))) || null;
  } catch (e) { return null; }
}

async function fetchAll(page, token, tag) {
  const map = new Map();
  let total0 = null, pno = 0, zeroStreak = 0, guard = 0;
  while (guard < 40 && zeroStreak < 2) {
    guard++; pno++;
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: pno, pageSize: 100 }, token));
    const d = q.data || {};
    const recs = d.records || d.list || d.items || d.rows || [];
    if (total0 === null) total0 = d.total ?? d.totalCount ?? null;
    let add = 0;
    for (const r of recs) { const k = r.quoteCode || r.id; if (!map.has(k)) { map.set(k, r); add++; } }
    console.log(`  [${tag} p${pno}] 本页 ${recs.length}, 新增 ${add}, 累计 ${map.size}, total ${d.total ?? '-'}`);
    zeroStreak = add === 0 ? zeroStreak + 1 : 0;
    if (recs.length === 0) break;
  }
  return { total0, recs: Array.from(map.values()) };
}

(async () => {
  console.log(`=== 全清 v2（二分拆批）· ${COMMIT ? '真删' : '演练'} · 端口 ${PORT} ===`);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await browser.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(10000);

  let token = await getToken(page);
  if (!token) { console.error('NO_TOKEN'); process.exit(2); }

  const forceHQ = async () => {
    try { execSync(`CDP_PORT=${PORT} node "${path.join(__dirname, 'pp_org_force.js')}" 999999`, { encoding: 'utf8', timeout: 180000, stdio: 'inherit' }); } catch (e) { console.log('切总部失败:', String(e.message).slice(0, 100)); }
    await sleep(4000);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(10000);
    token = await getToken(page);
    return await orgNow(page, token);
  };
  let org = await orgNow(page, token);
  console.log('机构:', org);
  if (org !== '总部') { org = await forceHQ(); console.log('切后:', org); }
  if (org !== '总部') { console.error('机构非总部，中止'); process.exit(2); }

  console.log('\n=== 1/4 抓取待删全量 ===');
  const before = await fetchAll(page, token, 'BEFORE');
  fs.writeFileSync(path.join(OUT_DIR, `清理前v2_${STAMP}.json`), JSON.stringify({ at: new Date().toISOString(), total0: before.total0, recs: before.recs }, null, 2));
  console.log(`待处理 ${before.recs.length} 条（接口 total ${before.total0}）`);
  if (!COMMIT) { console.log('演练结束'); process.exit(0); }
  if (!before.recs.length) { console.log('已空'); process.exit(0); }

  const byId = new Map(before.recs.map(r => [r.id, r]));
  const deleted = [];
  const blocked = [];
  let reqCount = 0;

  async function tryDel(ids) {
    reqCount++;
    let resp;
    try { resp = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids }, token)); }
    catch (e) { return { ok: false, msg: 'EXC:' + String(e.message).slice(0, 80) }; }
    const ok = resp.code === 200 || resp.code === 0 || resp.success === true;
    return { ok, msg: String(resp.message || resp.msg || ''), code: resp.code };
  }

  async function recurse(ids, depth) {
    if (!ids.length) return;
    // 顶层批次前复核机构态
    if (depth === 0) {
      const o = await orgNow(page, token);
      if (o !== '总部') {
        console.log(`  !! 机构漂移到「${o}」，切回…`);
        const o2 = await forceHQ();
        if (o2 !== '总部') { console.error('  机构无法恢复，中止'); process.exitCode = 3; return; }
      }
    }
    const r = await tryDel(ids);
    if (r.ok) {
      deleted.push(...ids);
      console.log(`  ${'  '.repeat(depth)}✅ ${ids.length} 条已删（累计 ${deleted.length}）`);
      await sleep(600);
      return;
    }
    if (ids.length === 1) {
      const rec = byId.get(ids[0]) || {};
      blocked.push({ id: ids[0], quoteCode: rec.quoteCode, quoteName: rec.quoteName, costCode: rec.costCode, costName: rec.costName, settFlow: rec.settFlow, settFlowName: rec.settFlowName, auditStatus: rec.auditStatus, dateRange: rec.dateRange, msg: r.msg });
      console.log(`  ${'  '.repeat(depth)}⛔ ${ids[0]} ${rec.quoteCode} 受限: ${r.msg}`);
      await sleep(400);
      return;
    }
    const mid = Math.ceil(ids.length / 2);
    console.log(`  ${'  '.repeat(depth)}↔ ${ids.length} 条失败（${r.msg||r.code}），拆 ${mid}+${ids.length - mid}`);
    await sleep(400);
    await recurse(ids.slice(0, mid), depth + 1);
    await recurse(ids.slice(mid), depth + 1);
  }

  console.log('\n=== 2/4 二分拆批删除 ===');
  const allIds = before.recs.map(r => r.id);
  // 按 100 条顶层分组，便于观察进度
  for (let i = 0; i < allIds.length; i += 100) {
    console.log(`\n-- 组 ${Math.floor(i / 100) + 1}/${Math.ceil(allIds.length / 100)} --`);
    await recurse(allIds.slice(i, i + 100), 0);
  }
  console.log(`\n请求数 ${reqCount}；已删 ${deleted.length}；受限 ${blocked.length}`);
  await sleep(3000);

  console.log('\n=== 3/4 删后复核 ===');
  const after = await fetchAll(page, token, 'AFTER');
  console.log(`\n删后 total=${after.total0}  实收=${after.recs.length}`);

  // 受限记录的分类统计
  const dist = {};
  for (const b of blocked) {
    const k = `auditStatus=${b.auditStatus} | ${b.costCode}→${b.settFlow} | ${b.msg}`;
    dist[k] = (dist[k] || 0) + 1;
  }
  console.log('\n=== 受限记录分类 ===');
  Object.entries(dist).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));

  const result = {
    at: new Date().toISOString(), org,
    before: { total0: before.total0, uniq: before.recs.length },
    deleted: deleted.length, blockedCount: blocked.length, reqCount,
    after: { total0: after.total0, uniq: after.recs.length },
    blocked,
    residual: after.recs.map(r => ({ id: r.id, quoteCode: r.quoteCode, quoteName: r.quoteName, costCode: r.costCode, settFlow: r.settFlow, auditStatus: r.auditStatus })),
  };
  fs.writeFileSync(path.join(OUT_DIR, `清理结果v2_${STAMP}.json`), JSON.stringify(result, null, 2));
  fs.writeFileSync('/tmp/pp_cleanup_v2.json', JSON.stringify(result, null, 2));
  console.log('\n=== 4/4 汇总 ===');
  console.log(JSON.stringify({ before: result.before, deleted: result.deleted, blocked: result.blockedCount, after: result.after }, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });
