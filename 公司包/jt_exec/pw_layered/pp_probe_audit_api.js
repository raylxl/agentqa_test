/**
 * 探测：平台价格已审核记录的反审核/作废接口
 * 1) 抓 JS bundle 里所有 quotePlatformFee/* 接口名
 * 2) 抓列表页已审核行的操作按钮文本
 */
const { chromium } = require('playwright');
const PORT = process.env.CDP_PORT || '9334';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);

  const jsUrls = new Set();
  page.on('response', r => {
    const u = r.url();
    if (/\.js(\?|$)/.test(u) && /ztoeco|ztoocc/.test(u)) jsUrls.add(u.split('?')[0]);
  });

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(15000);

  console.log(`=== 捕获 ${jsUrls.size} 个 JS ===`);
  const hits = new Set();
  for (const u of jsUrls) {
    try {
      const txt = await page.evaluate(async url => { const r = await fetch(url); return await r.text(); }, u);
      const m = txt.match(/quotePlatformFee\/[A-Za-z0-9_]+/g) || [];
      m.forEach(x => hits.add(x));
      // 也抓 audit 相关
      const m2 = txt.match(/["'`](\/[A-Za-z0-9_\/]*[Aa]udit[A-Za-z0-9_\/]*)["'`]/g) || [];
      m2.slice(0, 20).forEach(x => hits.add('AUDIT::' + x.replace(/["'`]/g, '')));
    } catch (_) {}
  }
  console.log('\n=== quotePlatformFee 接口清单 ===');
  [...hits].filter(x => x.startsWith('quotePlatformFee/')).sort().forEach(x => console.log('  ' + x));
  console.log('\n=== audit 相关路径（前 40） ===');
  [...hits].filter(x => x.startsWith('AUDIT::')).slice(0, 40).forEach(x => console.log('  ' + x.slice(7)));

  // 列表页操作按钮
  console.log('\n=== 列表页操作列按钮 ===');
  let fr = null;
  for (const f of page.frames()) {
    try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
  }
  if (fr) {
    const btns = await fr.locator('.el-table tbody tr').first().locator('button, .el-button, a').allInnerTexts().catch(() => []);
    console.log('  首行操作:', JSON.stringify(btns));
    // 取 auditStatus=1 的记录所在行的按钮
    const rows = fr.locator('.el-table tbody tr');
    const n = await rows.count();
    console.log(`  表格 ${n} 行`);
    for (let i = 0; i < Math.min(n, 5); i++) {
      const t = await rows.nth(i).allInnerTexts().catch(() => []);
      console.log(`  行${i}: ${JSON.stringify(t).slice(0, 200)}`);
    }
  } else console.log('  FRAME_NOT_FOUND');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
