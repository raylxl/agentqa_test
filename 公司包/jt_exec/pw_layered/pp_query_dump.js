/**
 * 平台价格 · 查询区结构 dump（不假设 form.el-form）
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
  const out = await fr.evaluate(() => {
    const res = {
      url: location.href,
      selectCount: document.querySelectorAll('.el-select').length,
      formCount: document.querySelectorAll('form').length,
      elFormCount: document.querySelectorAll('.el-form').length,
      // 页面上所有 label 文本
      labels: Array.from(document.querySelectorAll('label, .el-form-item__label, [class*=label]'))
        .map(e => (e.innerText || '').trim()).filter(Boolean).slice(0, 60),
      // 找含「费用名称」文本的任意元素
      feeNodes: [],
      // 所有 .el-select 的父链 class
      selChains: [],
    };
    document.querySelectorAll('*').forEach(e => {
      if (e.children.length === 0 && (e.innerText || '').trim() === '费用名称') {
        let chain = [];
        let p = e;
        for (let i = 0; i < 6 && p; i++) { chain.push(p.tagName + '.' + (p.className || '').toString().slice(0, 60)); p = p.parentElement; }
        res.feeNodes.push({ text: '费用名称', chain });
      }
    });
    document.querySelectorAll('.el-select').forEach((s, i) => {
      let chain = [];
      let p = s;
      for (let k = 0; k < 5 && p; k++) { chain.push(p.tagName + '.' + (p.className || '').toString().slice(0, 40)); p = p.parentElement; }
      res.selChains.push({ i, txt: (s.innerText || '').trim().slice(0, 40), chain });
    });
    return res;
  });
  console.log('url:', out.url);
  console.log('selectCount:', out.selectCount, 'formCount:', out.formCount, 'elFormCount:', out.elFormCount);
  console.log('\n=== 所有 label 文本 ===');
  console.log(JSON.stringify(out.labels, null, 1));
  console.log('\n=== 「费用名称」文本节点父链 ===');
  console.log(JSON.stringify(out.feeNodes, null, 1).slice(0, 3000));
  console.log('\n=== 所有 .el-select 父链 ===');
  console.log(JSON.stringify(out.selChains, null, 1).slice(0, 3000));
  fs.writeFileSync('/tmp/pp_query_dump.json', JSON.stringify(out, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
