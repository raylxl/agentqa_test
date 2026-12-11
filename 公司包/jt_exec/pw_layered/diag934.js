const { chromium } = require('playwright');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 20000 });
  const ctx = b.contexts()[0];
  const page = ctx.pages().find(p => p.url().includes('platformPrice'));
  console.log('page url:', page.url());
  await sleep(3000);
  const frames = page.frames();
  console.log('frame 数:', frames.length);
  for (const f of frames) {
    const tbl = await f.locator('.el-table').count().catch(() => -1);
    const bodyLen = await f.evaluate(() => document.body ? document.body.innerText.length : -1).catch(() => -1);
    console.log(`   ${String(tbl).padStart(3)} table | bodyLen=${bodyLen} | ${f.url().slice(0,95)}`);
  }
  process.exit(0);
})().catch(e => { console.error('ERR', e.message.slice(0,200)); process.exit(1); });
