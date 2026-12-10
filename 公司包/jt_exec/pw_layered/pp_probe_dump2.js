/**
 * 平台价格 · 新增弹框 · 通用结构 dump（不假设 el-form-item）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
  await fr.locator('button', { hasText: '新增' }).first().click({ timeout: 15000 });
  await sleep(3500);

  const out = await fr.evaluate(() => {
    // 找可见的 el-dialog（title=新增）中最内层那个
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => {
      const st = getComputedStyle(d);
      return st.display !== 'none' && (d.querySelector('.el-dialog__title')?.innerText || '').trim() === '新增';
    });
    if (!dlg) return { err: 'no dialog' };
    const html = dlg.outerHTML;
    // 提取所有带 label 文本的节点
    const labels = Array.from(dlg.querySelectorAll('[class*=label], label, .el-form-item__label'))
      .map(e => (e.innerText || '').trim()).filter(Boolean);
    // 所有 select
    const sels = Array.from(dlg.querySelectorAll('.el-select')).map(s => ({
      cls: s.className,
      txt: (s.innerText || '').trim().slice(0, 60),
      ph: s.querySelector('input')?.placeholder || '',
    }));
    // 所有 input
    const inps = Array.from(dlg.querySelectorAll('input')).map(i => ({
      ph: i.placeholder || '', type: i.type, cls: i.className.slice(0, 60),
    }));
    return {
      htmlLen: html.length,
      htmlHead: html.slice(0, 6000),
      labels: Array.from(new Set(labels)),
      sels, inps,
      formItemCount: dlg.querySelectorAll('.el-form-item').length,
      formCls: dlg.querySelector('form')?.className || null,
    };
  });
  fs.writeFileSync('/tmp/pp_probe_dump2.json', JSON.stringify(out, null, 2));
  console.log('htmlLen', out.htmlLen, 'formItemCount', out.formItemCount, 'formCls', out.formCls);
  console.log('LABELS:', JSON.stringify(out.labels, null, 1));
  console.log('SELS:', JSON.stringify(out.sels, null, 1));
  console.log('INPS:', JSON.stringify(out.inps.slice(0, 20), null, 1));
  console.log('--- HTML HEAD ---');
  console.log(out.htmlHead || out.err);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
