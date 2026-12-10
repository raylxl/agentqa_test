/**
 * 平台价格 · 存量 398 条全量配对分布（决定性证据：是否存在非法存量）
 * 用页面拦截到的接口 URL + 正确参数翻页（pageNo/pageSize）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), total: null, scanned: 0, pairs: {}, illegal: [], legalCount: 0 };

const LEGAL = new Set(['流量管理费|370', '业务管理费|360']);

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  let firstReq = null;
  page.on('request', r => {
    if (/quotePlatformFee\/getPageList/.test(r.url()) && !firstReq) {
      try { firstReq = JSON.parse(r.postData()); } catch (_) {}
    }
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
  await sleep(4000);
  console.log('首屏请求参数:', JSON.stringify(firstReq));

  const all = await fr.evaluate(async (base) => {
    const out = [];
    for (let p = 1; p <= 40; p++) {
      const body = Object.assign({}, base, { pageNo: p, pageSize: 100 });
      const r = await fetch('/phecda/api/cwbms/quotePlatformFee/getPageList', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const txt = await r.text();
      let j; try { j = JSON.parse(txt); } catch (_) { out.push({ page: p, raw: txt.slice(0, 200) }); break; }
      const recs = j?.data?.records || [];
      out.push({ page: p, n: recs.length, total: j?.data?.total, recs });
      if (recs.length < 100) break;
    }
    return out;
  }, firstReq || { pageNo: 1, pageSize: 10 });

  let scanned = 0, total = null;
  const pairs = {}, illegal = [];
  for (const pg of all) {
    if (pg.raw) { console.log('page', pg.page, 'RAW:', pg.raw); continue; }
    total = pg.total ?? total;
    scanned += pg.n;
    for (const rec of (pg.recs || [])) {
      const fee = rec.costName, flow = rec.settFlow, flowName = rec.settFlowName;
      const k = `${fee}|${flow}`;
      pairs[`${fee} + ${flowName}(${flow})`] = (pairs[`${fee} + ${flowName}(${flow})`] || 0) + 1;
      if (!LEGAL.has(k)) illegal.push({ code: rec.quoteCode, name: rec.quoteName, fee, flow, flowName });
    }
  }
  R.total = total; R.scanned = scanned; R.pairs = pairs; R.illegal = illegal.slice(0, 50);
  R.illegalCount = illegal.length; R.legalCount = scanned - illegal.length;

  console.log(`\n=== 全量扫描结果 ===`);
  console.log(`接口 total=${total}  实际扫描=${scanned} 条`);
  console.log(`\n=== 配对分布 ===`);
  Object.entries(pairs).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${k}: ${v} 条`));
  console.log(`\n=== 非法组合（联动下应不可达）===`);
  console.log(`  数量: ${illegal.length} 条`);
  illegal.slice(0, 20).forEach(x => console.log(`    ${x.code} ${x.name} → ${x.fee} + ${x.flowName}(${x.flow})`));

  fs.writeFileSync('/tmp/pp_stock_full.json', JSON.stringify(R, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
