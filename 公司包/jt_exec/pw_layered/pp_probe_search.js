/** 探测平台价格查询区结构 */
const { chromium } = require('playwright');
const PORT = process.env.CDP_PORT || '9334';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(15000);

  for (const f of page.frames()) {
    let hasTable = false;
    try { hasTable = await f.locator('.el-table').count() > 0; } catch (_) {}
    if (!hasTable) continue;
    console.log('=== FRAME:', f.url().slice(0, 80), '===');
    // 所有 form input 的 placeholder
    const ins = f.locator('input');
    const n = await ins.count();
    console.log(`total inputs: ${n}`);
    for (let i = 0; i < Math.min(n, 25); i++) {
      const el = ins.nth(i);
      const ph = await el.getAttribute('placeholder').catch(() => null);
      const cls = await el.getAttribute('class').catch(() => '');
      const type = await el.getAttribute('type').catch(() => '');
      const vis = await el.isVisible().catch(() => false);
      console.log(`  [${i}] visible=${vis} type=${type} ph=${JSON.stringify(ph)} cls=${(cls || '').slice(0, 60)}`);
    }
    // 按钮
    const btns = await f.locator('button').allInnerTexts().catch(() => []);
    console.log('  buttons:', JSON.stringify(btns.filter(Boolean)));
    // 查询区容器
    for (const sel of ['.el-form', '.search-form', '.filter-wrap', '.el-row']) {
      const c = await f.locator(sel).count();
      if (c) console.log(`  ${sel}: ${c}`);
    }
    break;
  }
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
