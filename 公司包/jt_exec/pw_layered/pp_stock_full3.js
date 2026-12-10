/**
 * 平台价格 · 存量全量配对分布（v3：UI 翻页 + 拦截响应，不构造加密请求体）
 * 398 条，每页 100 条 → 4 页
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), total: null, scanned: 0, pairs: {}, illegal: [], pages: [] };
const LEGAL = new Set(['流量管理费|370', '业务管理费|360']);

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();

  let pending = null;
  const allRecs = [];
  page.on('response', async r => {
    if (!/quotePlatformFee\/getPageList/.test(r.url())) return;
    try {
      const j = await r.json();
      const d = j?.data || {}; const recs = d.records || d.list || d.items || d.rows || [];
      pending = { recs, total: d.total ?? d.totalCount ?? null, keys: Object.keys(d) };
    } catch (_) {}
  });

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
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
  if (pending) console.log('首屏结构 keys=', JSON.stringify(pending.keys), 'n=', pending.recs.length, 'total=', pending.total);

  // 先切每页 100 条
  try {
    const szSel = fr.locator('.el-pagination .el-select').first();
    await szSel.click({ timeout: 8000 });
    await sleep(1200);
    const opt100 = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: /100\s*条/ }).first();
    if (await opt100.count()) {
      pending = null;
      await opt100.click({ timeout: 8000 });
      for (let i = 0; i < 30 && !pending; i++) await sleep(500);
      console.log('已切 100 条/页，返回', pending?.recs?.length, '条, total=', pending?.total);
    } else {
      console.log('!! 未见 100 条/页选项');
    }
  } catch (e) { console.log('切页大小失败:', e.message.slice(0, 80)); }

  if (pending) allRecs.push(...pending.recs);
  const total = pending?.total ?? null;

  // 翻页：点下一页
  let guard = 0;
  while (allRecs.length < (total || 0) && guard < 20) {
    guard++;
    const nextBtn = fr.locator('.el-pagination button.btn-next, .el-pagination .btn-next').first();
    const disabled = await nextBtn.getAttribute('disabled').catch(() => null);
    if (disabled !== null) { console.log('下一页禁用，停止'); break; }
    pending = null;
    await nextBtn.click({ timeout: 10000 }).catch(e => console.log('点下一页失败:', e.message.slice(0, 60)));
    for (let i = 0; i < 30 && !pending; i++) await sleep(500);
    if (!pending || !pending.recs.length) { console.log('无新数据，停止'); break; }
    allRecs.push(...pending.recs);
    console.log(`  已收集 ${allRecs.length}/${total}`);
  }

  // 统计
  const pairs = {}, illegal = [];
  for (const rec of allRecs) {
    const fee = rec.costName, flow = rec.settFlow, flowName = rec.settFlowName;
    const k = `${fee} + ${flowName}(${flow})`;
    pairs[k] = (pairs[k] || 0) + 1;
    if (!LEGAL.has(`${fee}|${flow}`)) illegal.push({ code: rec.quoteCode, name: rec.quoteName, fee, flow, flowName });
  }
  R.total = total; R.scanned = allRecs.length; R.pairs = pairs; R.illegalCount = illegal.length;
  R.illegal = illegal.slice(0, 30);

  console.log(`\n=== 全量扫描 ===`);
  console.log(`接口 total=${total}  实收=${allRecs.length} 条`);
  console.log(`\n=== 配对分布 ===`);
  Object.entries(pairs).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${k}: ${v} 条`));
  console.log(`\n=== 非法组合（联动下 UI 不可达）===`);
  console.log(`  ${illegal.length} 条`);
  illegal.slice(0, 20).forEach(x => console.log(`    ${x.code} ${x.name} → ${x.fee} + ${x.flowName}(${x.flow})`));

  fs.writeFileSync('/tmp/pp_stock_full.json', JSON.stringify(R, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
