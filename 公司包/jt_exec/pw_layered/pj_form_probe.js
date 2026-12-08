/**
 * pj_form_probe.js — 新增表单 DOM 结构探针：点新增→dump 表单 label/控件结构（修定位器用）
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 20; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) {
      if (fr.url().includes('basePrice1') && await fr.locator('button:has-text("新增")').count().catch(() => 0)) { f = fr; break; }
    }
    if (f) break;
  }
  if (!f) { console.log('列表页未就绪'); process.exit(0); }
  await f.locator('button:has-text("新增")').first().click();
  await new Promise(r => setTimeout(r, 25000));
  const selCnt = await f.locator('.el-drawer .el-select').count().catch(() => 0);
  console.log('drawer内select数:', selCnt);
  if (selCnt) {
    const labels = await f.locator('.el-drawer label, .el-drawer .el-form-item__label').allInnerTexts().catch(() => []);
    console.log('drawer标签:', labels.slice(0, 16).join('｜'));
  }
  // dump：所有含「小票/费用/派件」文本的元素及其结构路径
  const struct = await f.evaluate(() => {
    const out = [];
    const walk = (el, path) => {
      if (!el || el.children.length > 60) return;
      const t = (el.childNodes.length === 1 && el.textContent) ? el.textContent.trim().slice(0, 10) : '';
      if (t && /小票|费用名称|费用类型/.test(t)) {
        out.push({ text: t, tag: el.tagName, cls: String(el.className).slice(0, 30), path: path.slice(0, 6) });
      }
      for (const c of el.children) walk(c, path.concat(el.tagName + '.' + String(el.className).split(' ')[0]));
    };
    walk(document.body, []);
    return out.slice(0, 12);
  }).catch(() => []);
  console.log('结构:', JSON.stringify(struct, null, 1));
  // 表单容器是什么
  const formInfo = await f.evaluate(() => {
    const dlg = document.querySelector('.el-dialog, .el-drawer, [class*=dialog], [class*=modal]');
    const forms = document.querySelectorAll('.el-form');
    return { dialog: dlg ? String(dlg.className).slice(0, 40) : null, formCount: forms.length, bodyLen: document.body.innerText.length };
  }).catch(() => ({}));
  console.log('容器:', JSON.stringify(formInfo));
  const drawerTxt = await f.evaluate(() => {
    const d = document.querySelector('.el-drawer, [class*=drawer]');
    return d ? d.innerText.slice(0, 600) : '(drawer 未找到)';
  }).catch(() => '(err)');
  console.log('drawer文本:', String(drawerTxt).replace(/\n/g, '⏎'));
  await p.screenshot({ path: '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/派件费分章/evidence/ADD_新增drawer_30s.png' }).catch(() => {});
  const drawerTxt2 = await f.evaluate(() => {
    const d = document.querySelector('.el-drawer, [class*=drawer]');
    return d ? d.innerText.slice(0, 800) : '(无)';
  }).catch(() => '(err)');
  console.log('drawer文本30s:', String(drawerTxt2).replace(/\n/g, '⏎').slice(0, 400));
  const html = await f.evaluate(() => {
    const all = Array.from(document.querySelectorAll('.el-drawer, .el-overlay, [class*=modal]'));
    const info = all.map(d => ({ cls: String(d.className).slice(0, 40), label: d.getAttribute('aria-label') || '', text: (d.innerText || '').slice(0, 60), inputs: d.querySelectorAll('input, select, .el-select').length }));
    return JSON.stringify(info, null, 1).slice(0, 1200);
  }).catch(() => '(err)');
  console.log('全部容器:', html);
  const dlg = f.locator('.el-overlay.el-modal-dialog', { hasText: '新增报价' }).first();
  if (await dlg.count()) {
    let feeSel = null;
    for (const fl of ['费用名称', '费用类型']) {
      const c = dlg.locator('.el-form-item', { hasText: fl }).first().locator('.el-select').first();
      if (await c.count()) { feeSel = c; break; }
    }
    if (!feeSel) feeSel = dlg.locator('.el-select').first();
    console.log('费用select定位:', feeSel ? 'OK' : 'FAIL');
    if (feeSel) {
      await feeSel.click();
      await new Promise(r => setTimeout(r, 1500));
      const opts = f.locator('.el-select-dropdown:visible .el-select-dropdown__item');
      const n = await opts.count();
      const texts = [];
      for (let i2 = 0; i2 < Math.min(n, 12); i2++) texts.push((await opts.nth(i2).innerText().catch(() => '')).trim());
      console.log('费用名称候选:', texts.join('|'));
      const pjOpt = f.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: '派件费' }).first();
      if (await pjOpt.count()) {
        await pjOpt.click();
        await new Promise(r => setTimeout(r, 5000));
        await dlg.locator('.el-dialog__body, .el-form').first().evaluate(el => { el.scrollTop = el.scrollHeight; }).catch(() => {});
        await new Promise(r => setTimeout(r, 2000));
        const smallCnt = await dlg.locator('.el-form-item', { hasText: '单件小票' }).count().catch(() => 0);
        console.log('小票字段count(7s滚):', smallCnt);
        const feeVal = await dlg.locator('.el-form-item', { hasText: '费用名称' }).first().locator('.el-select input').first().inputValue().catch(() => '(读失败)');
        console.log('费用名称已选值:', JSON.stringify(feeVal));
        const dlgTxt = await dlg.innerText().catch(() => '');
        const hasTxt = /单件小票/.test(dlgTxt);
        console.log('dialog含单件小票:', hasTxt);
        if (hasTxt) {
          const idx = dlgTxt.indexOf('单件小票');
          console.log('小票上下文:', dlgTxt.slice(Math.max(0, idx-20), idx+40).replace(/\n/g, '⏎'));
        }
        if (smallCnt) {
          const smallSel = dlg.locator('.el-form-item', { hasText: '单件小票' }).first().locator('.el-select').first();
          if (await smallSel.count()) {
            await smallSel.click();
            await new Promise(r => setTimeout(r, 1000));
            const smallOpts = f.locator('.el-select-dropdown:visible .el-select-dropdown__item');
            const st = [];
            const n2 = await smallOpts.count();
            for (let i3 = 0; i3 < Math.min(n2, 6); i3++) st.push((await smallOpts.nth(i3).innerText().catch(() => '')).trim());
            console.log('小票候选集:', st.join('|'));
          }
        }
      } else { console.log('候选无派件费'); }
    }
  } else { console.log('新增dialog未找到'); }

  const saveBtn = dlg.locator('button:has-text("保 存"), button:has-text("保存"), button:has-text("确定"), .el-dialog__footer button').first();
  const netLog2 = [];
  p.on('request', r => { if (r.url().includes('phecda') && !r.url().includes('getBaseQuoteList')) netLog2.push(r.method() + ' ' + r.url().slice(60, 130) + ' body=' + (r.postData() || '').slice(0, 150)); });
  if (await saveBtn.count()) { await saveBtn.click().catch(() => {}); }
  await new Promise(r => setTimeout(r, 4000));
  console.log('保存请求:', netLog2.slice(0, 5).join(' | '));
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
