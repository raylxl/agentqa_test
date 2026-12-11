const { chromium } = require('playwright');
const PORT = process.env.CDP_PORT || '9334';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);
  let fr = null;
  for (const f of page.frames()) { try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {} }
  if (!fr) { console.log('NO_FRAME'); process.exit(2); }
  const rows = fr.locator('.el-table tbody tr');
  console.log('rows', await rows.count());
  // 点第一行的「更多」
  const more = rows.first().locator('button:has-text("更多"), .el-button:has-text("更多")').first();
  console.log('more count', await more.count());
  await more.click({ timeout: 15000 });
  await sleep(2000);
  const items = await page.locator('.el-dropdown-menu:visible li, .el-popper:visible li').allInnerTexts().catch(()=>[]);
  console.log('下拉项:', JSON.stringify(items));
  // 截图
  await page.screenshot({ path: '/tmp/more_menu.png' });
  // 也点详情看有没有反审核
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
