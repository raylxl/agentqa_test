/**
 * 平台价格 · 存量数据配对分布（v2：走真实查询动作 + 拦截响应，不猜接口）
 * 策略：设 pageSize=100，翻页收集，统计 (费用名称, 结算流向) 配对
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), apiCalls: [], pages: [], pairs: {} };

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();

  // 拦截所有 XHR，记录 URL 与响应体
  const captured = [];
  page.on('response', async r => {
    const u = r.url();
    if (!/gateway-ll|sys-gw-ll/.test(u)) return;
    try {
      const ct = r.headers()['content-type'] || '';
      if (!ct.includes('json')) return;
      const j = await r.json();
      captured.push({ url: u, body: j });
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
  console.log('frame ok, 等首屏请求...');
  await sleep(5000);

  console.log('\n=== 捕获到的接口 ===');
  const seen = new Set();
  for (const c of captured) {
    const short = c.url.replace('http://gateway-ll.test.ztoeco.com', '').replace('http://sys-gw-ll.test.ztoeco.com', '[sys]');
    if (seen.has(short)) continue;
    seen.add(short);
    const d = c.body?.data;
    const hasRecs = d && (d.records || d.items || d.list || d.total !== undefined);
    console.log(`  ${short}  ${hasRecs ? '★有分页数据 total=' + (d.total ?? d.totalCount) : ''}`);
    R.apiCalls.push({ url: short, keys: d ? Object.keys(d).slice(0, 8) : null, total: d?.total });
  }

  // 找列表接口（有 records/items 数组的）
  const listCall = captured.find(c => {
    const d = c.body?.data;
    return d && (Array.isArray(d.records) || Array.isArray(d.items) || Array.isArray(d.list));
  });
  if (!listCall) {
    console.log('\n!! 未捕获到列表分页响应，dump 全部 captured URL:');
    captured.forEach(c => console.log('   ', c.url));
    fs.writeFileSync('/tmp/pp_stock_dist.json', JSON.stringify(R, null, 2));
    process.exit(3);
  }

  const d0 = listCall.body.data;
  const arr = d0.records || d0.items || d0.list;
  console.log(`\n=== 列表接口命中：${listCall.url} ===`);
  console.log(`  total=${d0.total}  本页=${arr.length}`);
  console.log(`  首条字段: ${Object.keys(arr[0] || {}).join(', ')}`);
  console.log(`  首条样本: ${JSON.stringify(arr[0]).slice(0, 800)}`);

  // 统计本页配对
  const pairStat = {};
  for (const r of arr) {
    const fee = r.costName || r.costCode || '?';
    const flow = r.settFlowName || r.settFlow || '?';
    const k = `${fee} + ${flow}`;
    pairStat[k] = (pairStat[k] || 0) + 1;
  }
  console.log('\n=== 本页配对分布 ===');
  Object.entries(pairStat).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${k}: ${v}`));
  R.pairs = pairStat;
  R.total = d0.total;
  R.pageSize = arr.length;
  R.sample = arr[0];

  fs.writeFileSync('/tmp/pp_stock_dist.json', JSON.stringify(R, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
