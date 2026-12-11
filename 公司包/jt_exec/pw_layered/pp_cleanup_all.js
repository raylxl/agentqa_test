/**
 * 平台价格 · 存量数据全清（2026-12-11 用户授权「那就全部清理掉」）
 *
 * 纪律：
 *   1. 删除前实时全量抓取（去重累积 + 连续2页零新增终止），落盘为清理前权威清单
 *   2. 机构态必须=总部，否则中止（每批次前复核）
 *   3. 分批 deleteIds（每批 ≤50），逐批打印响应
 *   4. 删后复核：getPageList total 必须为 0，残留逐条列出
 *
 * 用法：node pp_cleanup_all.js            # 演练（只抓取+打印，不删）
 *      node pp_cleanup_all.js --commit   # 真删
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

/** 去重累积全量抓取：连续 2 页零新增终止 */
async function fetchAll(page, token, tag) {
  const map = new Map();
  let total0 = null, pno = 0, zeroStreak = 0, guard = 0;
  const pageLog = [];
  while (guard < 40 && zeroStreak < 2) {
    guard++; pno++;
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: pno, pageSize: 100 }, token));
    const d = q.data || {};
    const recs = d.records || d.list || d.items || d.rows || [];
    if (total0 === null) total0 = d.total ?? d.totalCount ?? null;
    let add = 0;
    for (const r of recs) {
      const k = r.quoteCode || r.id;
      if (!map.has(k)) { map.set(k, r); add++; }
    }
    pageLog.push({ p: pno, n: recs.length, add, uniq: map.size, total: d.total });
    console.log(`  [${tag} p${pno}] 本页 ${recs.length}, 新增 ${add}, 累计 ${map.size}, 接口total ${d.total ?? '-'}`);
    zeroStreak = add === 0 ? zeroStreak + 1 : 0;
    if (recs.length === 0) break;
  }
  return { total0, recs: Array.from(map.values()), pageLog };
}

(async () => {
  console.log(`=== 模式：${COMMIT ? '真删' : '演练（不删）'} · 端口 ${PORT} ===`);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(10000);

  let token = await getToken(page);
  if (!token) { console.error('NO_TOKEN — 未登录'); process.exit(2); }
  let org = await orgNow(page, token);
  console.log('当前机构:', org);
  // 机构态漂移是环境常态（UI 切换法在 headerOrgText 拼接时不可用，改 API 法）
  const forceHQ = async () => {
    try { execSync(`CDP_PORT=${PORT} node "${path.join(__dirname, 'pp_org_force.js')}" 999999`, { encoding: 'utf8', timeout: 180000, stdio: 'inherit' }); } catch (e) { console.log('强制切总部失败:', String(e.message).slice(0, 120)); }
    await sleep(4000);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(10000);
    token = await getToken(page);
    return await orgNow(page, token);
  };
  if (org !== '总部') { console.log('切回总部…'); org = await forceHQ(); console.log('切后机构:', org); }
  if (org !== '总部') { console.error('机构非总部，中止'); process.exit(2); }

  // ---------- 1. 清理前实时全量 ----------
  console.log('\n=== 1/4 清理前实时全量抓取 ===');
  const before = await fetchAll(page, token, 'BEFORE');
  fs.writeFileSync(path.join(OUT_DIR, `清理前实时全量_${STAMP}.json`), JSON.stringify({
    at: new Date().toISOString(), org, mode: COMMIT ? 'commit' : 'dry-run',
    total0: before.total0, uniq: before.recs.length, pageLog: before.pageLog, recs: before.recs,
  }, null, 2));
  console.log(`\n清理前：接口total=${before.total0}  唯一实收=${before.recs.length}`);

  // 分布统计（供报告核对）
  const dist = {};
  for (const r of before.recs) {
    const k = `${r.costCode || 'NULL'} ${r.costName || ''} → ${r.settFlow ?? 'NULL'} ${r.settFlowName || ''}`;
    dist[k] = (dist[k] || 0) + 1;
  }
  console.log('组合分布:');
  Object.entries(dist).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`   ${v.toString().padStart(4)}  ${k}`));

  if (!COMMIT) {
    console.log(`\n演练结束。待删 ${before.recs.length} 条。加 --commit 才真删。`);
    console.log('id 前 10:', before.recs.slice(0, 10).map(r => r.id).join(','));
    process.exit(0);
  }
  if (before.recs.length === 0) { console.log('无可删项'); process.exit(0); }

  // ---------- 2. 分批删除 ----------
  console.log('\n=== 2/4 分批删除（每批 50） ===');
  const ids = before.recs.map(r => r.id).filter(Boolean);
  const BATCH = 50;
  let okCount = 0, failBatches = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    // 每批前复核机构态（防漂移）
    const o = await orgNow(page, token);
    if (o !== '总部') {
      console.log(`  !! 批 ${Math.floor(i / BATCH) + 1} 前机构漂移到「${o}」，切回…`);
      token = await getToken(page);
      const o2 = await forceHQ();
      if (o2 !== '总部') { console.error('  机构无法恢复总部，中止'); failBatches.push({ at: i, reason: 'org-drift' }); break; }
      console.log('  已恢复总部，继续');
      token = await getToken(page);
    }
    let resp;
    try { resp = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: chunk }, token)); }
    catch (e) { console.log(`  批 ${Math.floor(i / BATCH) + 1} 异常: ${e.message.slice(0, 100)}`); failBatches.push({ at: i, reason: e.message.slice(0, 100) }); await sleep(1500); continue; }
    const ok = resp.code === 200 || resp.success === true || resp.code === 0;
    console.log(`  批 ${Math.floor(i / BATCH) + 1} (${chunk.length} 条) code=${resp.code} msg=${String(resp.message || resp.msg || '').slice(0, 60)} ${ok ? 'OK' : '!!'}`);
    if (ok) okCount += chunk.length; else failBatches.push({ at: i, resp: JSON.stringify(resp).slice(0, 200) });
    await sleep(1200);
  }
  console.log(`\n提交删除 ${okCount} 条，失败批 ${failBatches.length} 个`);
  await sleep(3000);

  // ---------- 3. 删后复核 ----------
  console.log('\n=== 3/4 删后复核 ===');
  const after = await fetchAll(page, token, 'AFTER');
  console.log(`\n删后：接口total=${after.total0}  唯一实收=${after.recs.length}`);

  // ---------- 4. 结果落盘 ----------
  const result = {
    at: new Date().toISOString(), org,
    before: { total0: before.total0, uniq: before.recs.length },
    submitted: okCount, failBatches,
    after: { total0: after.total0, uniq: after.recs.length },
    residual: after.recs.map(r => ({ id: r.id, quoteCode: r.quoteCode, quoteName: r.quoteName, costCode: r.costCode, settFlow: r.settFlow })),
  };
  fs.writeFileSync(path.join(OUT_DIR, `清理结果_${STAMP}.json`), JSON.stringify(result, null, 2));
  fs.writeFileSync('/tmp/pp_cleanup_result.json', JSON.stringify(result, null, 2));
  console.log('\n=== 4/4 结果 ===');
  console.log(JSON.stringify({ before: result.before, submitted: result.submitted, after: result.after, residualCount: result.residual.length }, null, 2));
  process.exit(result.residual.length === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
