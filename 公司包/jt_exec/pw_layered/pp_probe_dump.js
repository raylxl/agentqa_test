/**
 * 平台价格 · 新增弹框结构 dump（定位 费用名称/结算流向 控件所在 frame 与 DOM 形态）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), frames: [], dialogs: [] };

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  let fr = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    for (const f of page.frames()) {
      try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
    }
    if (fr) break;
  }
  console.log('frames before add:');
  for (const f of page.frames()) console.log('  -', f.url().slice(0, 120));

  await fr.locator('button', { hasText: '新增' }).first().click({ timeout: 15000 });
  await sleep(3500);

  console.log('\nframes after add:');
  for (const f of page.frames()) console.log('  -', f.url().slice(0, 120));

  // dump 每个 frame 的弹框
  for (const f of page.frames()) {
    try {
      const d = await f.evaluate(() => {
        const out = { url: location.href, dialogs: [] };
        document.querySelectorAll('.el-dialog, .el-drawer, [role=dialog]').forEach(dlg => {
          const st = getComputedStyle(dlg);
          if (st.display === 'none') return;
          const items = [];
          dlg.querySelectorAll('.el-form-item').forEach(it => {
            const lab = (it.querySelector('.el-form-item__label')?.innerText || '').trim();
            const hasSel = !!it.querySelector('.el-select');
            const hasInput = !!it.querySelector('input');
            const selTxt = hasSel ? (it.querySelector('.el-select')?.innerText || '').trim() : '';
            items.push({ label: lab, hasSel, hasInput, selTxt: selTxt.slice(0, 40) });
          });
          out.dialogs.push({
            title: (dlg.querySelector('.el-dialog__title, .el-drawer__title')?.innerText || '').trim(),
            itemCount: items.length,
            items,
          });
        });
        return out;
      });
      if (d.dialogs.length) R.dialogs.push(d);
    } catch (_) {}
  }
  fs.writeFileSync('/tmp/pp_probe_dump.json', JSON.stringify(R, null, 2));
  console.log('\n=== DIALOG DUMP ===');
  console.log(JSON.stringify(R.dialogs, null, 2).slice(0, 4000));
  await page.screenshot({ path: '/tmp/pp_probe_dump.png' });
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
