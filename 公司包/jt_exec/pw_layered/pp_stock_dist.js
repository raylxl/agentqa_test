/**
 * 平台价格 · 存量数据「费用名称↔结算流向」配对分布（只读，决定性证据）
 * 目的：若库内存在大量「业务管理费+总部收操作仓」存量记录，说明联动并非硬约束，
 *      189 处改册的前提不成立；若存量全部合法，则联动是硬约束，改册成立。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), pages: [] };

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  let listResp = null;
  page.on('response', async r => {
    if (/getPageList|quotePlatformFee/i.test(r.url()) && /list|page/i.test(r.url())) {
      try { const j = await r.json(); if (j && j.data && j.data.records) listResp = j; } catch (_) {}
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

  // 直接调列表接口拿全量（页面上下文 fetch，走微应用拦截器）
  const data = await fr.evaluate(async () => {
    const out = [];
    for (let p = 1; p <= 30; p++) {
      try {
        const r = await fetch('/phecda/api/cwbms/quotePlatformFee/getPageList', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pageNo: p, pageSize: 100 }),
        });
        const j = await r.json();
        const recs = j?.data?.records || j?.data?.items || j?.data?.list || [];
        const total = j?.data?.total;
        out.push({ page: p, got: recs.length, total, sample: recs.slice(0, 2) });
        if (recs.length < 100) break;
      } catch (e) { out.push({ page: p, err: e.message }); break; }
    }
    return out;
  });

  console.log('=== 列表接口分页探测 ===');
  data.forEach(d => console.log(`  page ${d.page}: got=${d.got} total=${d.total} ${d.err ? 'ERR=' + d.err : ''}`));
  console.log('\n=== 首条记录字段 ===');
  console.log(JSON.stringify(data[0]?.sample?.[0], null, 1).slice(0, 2000));

  fs.writeFileSync('/tmp/pp_stock_dist.json', JSON.stringify({ R, data }, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
