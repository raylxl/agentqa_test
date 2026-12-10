/**
 * 查清第三值 380（总部付操作仓）的来源：是合法枚举还是脏数据？
 * settFLowActivity 传 W70 只返回 370、传 W80 只返回 360，那 380 从哪来？
 */
const { chromium } = require('playwright');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  const cap = [];
  page.on('response', async r => {
    if (/settFLowActivity|getPageList/.test(r.url())) {
      try { cap.push({ url: r.url().replace('http://gateway-ll.test.ztoeco.com', ''), body: await r.json() }); } catch (_) {}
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
  await sleep(5000);

  // 用页面上下文直接调 settFLowActivity，试不同 businessType / activityFlag 组合
  const probe = await fr.evaluate(async () => {
    const out = [];
    const combos = [
      { costCode: 'W70', businessType: 4, activityFlag: true },
      { costCode: 'W80', businessType: 4, activityFlag: true },
      { costCode: 'W70', businessType: 4, activityFlag: false },
      { costCode: 'W80', businessType: 4, activityFlag: false },
      // 可能的 380：W70 付操作仓？
      { costCode: 'W70', businessType: 1, activityFlag: true },
      { costCode: 'W80', businessType: 1, activityFlag: true },
    ];
    for (const b of combos) {
      try {
        const r = await fetch('/phecda/api/wbms/basic/settFLowActivity', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
        });
        const j = await r.json();
        out.push({ req: b, resp: j?.data });
      } catch (e) { out.push({ req: b, err: e.message }); }
    }
    return out;
  });
  console.log('=== settFLowActivity 多参数探测 ===');
  probe.forEach(p => console.log(`  ${JSON.stringify(p.req)}\n     → ${JSON.stringify(p.resp) || p.err}`));

  // 查 380 记录的详情
  const codeInput = fr.locator('.modelItem input[placeholder*="请输入"]').first();
  // 先找一条 380 记录编码：从之前扫描结果 PTF092157 是 370；需要重新找 380
  // 用列表数据找
  const find380 = await fr.evaluate(async () => {
    const out = [];
    for (let p = 1; p <= 5; p++) {
      const r = await fetch('/phecda/api/cwbms/quotePlatformFee/getPageList', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageNo: p, pageSize: 100 }),
      }).catch(() => null);
      if (!r) break;
      const j = await r.json().catch(() => null);
      const recs = j?.data?.records || j?.data?.items || [];
      recs.forEach(x => { if (x.settFlow === 380) out.push({ code: x.quoteCode, name: x.quoteName, costName: x.costName, costCode: x.costCode, settFlow: x.settFlow, settFlowName: x.settFlowName }); });
      if (recs.length < 100) break;
    }
    return out.slice(0, 10);
  }).catch(e => ({ err: e.message }));
  console.log('\n=== 380 记录样本 ===');
  console.log(JSON.stringify(find380, null, 1));

  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
