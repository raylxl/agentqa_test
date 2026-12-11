/**
 * D1 原始数据留存 v2：修掉「翻页期间数据增长 → offset 漂移 → 重复/遗漏」
 *
 * 修正点：
 *   1. 按 quoteCode 去重累积（漂移造成的重复直接折叠）
 *   2. 终止条件改为「连续 2 页零新增唯一编码」，而非 scanned>=total
 *   3. 记录每页响应时刻，判断数据是否在翻页窗口内增长
 *   4. 校验最终唯一编码数 vs 首屏 total（差异=漂移幅度，如实记录）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  // 复用已打开的 platformPrice 页（9334 上已有且登录态/机构态就位）
  let page = ctx.pages().reverse().find(p => p.url().includes('platformPrice'));
  if (!page) { page = await ctx.newPage(); }
  const map = new Map();          // quoteCode -> rec（去重）
  const pageLog = [];
  let pending = null;

  page.on('response', async r => {
    if (!/quotePlatformFee\/getPageList/.test(r.url())) return;
    try {
      const j = await r.json();
      const d = j?.data || {};
      const recs = d.records || d.list || d.items || d.rows || [];
      pending = { recs, total: d.total ?? d.totalCount ?? null, at: Date.now() };
    } catch (_) {}
  });

  if (!page.url().includes('platformPrice')) {
    await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  }
  let fr = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    for (const f of page.frames()) {
      try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
    }
    if (fr) break;
  }
  if (!fr) { console.error('FRAME_NOT_FOUND'); process.exit(2); }
  await sleep(5000);

  // dump 分页大小可选项
  try {
    const szSel = fr.locator('.el-pagination .el-select').first();
    await szSel.click({ timeout: 8000 });
    await sleep(1000);
    const opts = await fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').allInnerTexts();
    console.log('分页可选:', JSON.stringify(opts));
    const opt100 = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: /100\s*条/ }).first();
    if (await opt100.count()) {
      pending = null;
      await opt100.click({ timeout: 8000 });
      for (let i = 0; i < 30 && !pending; i++) await sleep(500);
    } else { await page.keyboard.press('Escape').catch(()=>{}); }
  } catch (e) { console.log('切页大小失败:', e.message.slice(0, 80)); }

  const t0 = Date.now();
  let total0 = null;
  const absorb = (tag) => {
    if (!pending) return 0;
    let add = 0;
    for (const r of pending.recs) {
      const k = r.quoteCode || r.id || JSON.stringify(r).slice(0, 60);
      if (!map.has(k)) { map.set(k, r); add++; }
    }
    if (total0 === null) total0 = pending.total;
    pageLog.push({ tag, n: pending.recs.length, add, uniqNow: map.size, total: pending.total, dt: pending.at - t0 });
    console.log(`  [${tag}] 本页 ${pending.recs.length} 条, 新增 ${add}, 累计唯一 ${map.size}, 接口total ${pending.total}`);
    pending = null;
    return add;
  };

  absorb('p1');

  let guard = 0, pno = 1, zeroStreak = 0;
  while (guard < 25 && zeroStreak < 2) {
    guard++; pno++;
    const nextBtn = fr.locator('.el-pagination button.btn-next, .el-pagination .btn-next').first();
    const disabled = await nextBtn.getAttribute('disabled').catch(() => null);
    if (disabled !== null) { console.log('下一页禁用，数据取尽'); break; }
    await nextBtn.click({ timeout: 10000 }).catch(() => {});
    for (let i = 0; i < 40 && !pending; i++) await sleep(400);
    if (!pending) { console.log(`  p${pno} 无响应，放弃`); break; }
    const add = absorb('p' + pno);
    zeroStreak = add === 0 ? zeroStreak + 1 : 0;
    if (map.size >= (pending?.total ?? total0 ?? 0) && add === 0) break;
  }

  const recs = Array.from(map.values());
  fs.writeFileSync('/tmp/pp_d1_raw.json', JSON.stringify({
    at: new Date().toISOString(), total0, uniq: recs.length, drift: (total0 ?? 0) - recs.length, pageLog, recs
  }, null, 2));
  console.log(`\n落盘 /tmp/pp_d1_raw.json  首屏total=${total0}  唯一实收=${recs.length}  漂移=${(total0 ?? 0) - recs.length}`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
