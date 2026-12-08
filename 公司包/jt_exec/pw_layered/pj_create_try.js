/**
 * pj_create_try.js — 最小必填集保存：抓 createBase 请求体或校验提示（推断必填项）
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
  await f.locator('button:has-text("新增")').first().click();
  await new Promise(r => setTimeout(r, 5000));
  const dlg = f.locator('.el-overlay.el-modal-dialog', { hasText: '新增报价' }).first();
  await dlg.locator('input[placeholder="请输入报价名称"]').first().fill('PJTEST-A1');
  await dlg.locator('.el-select').first().click();
  await new Promise(r => setTimeout(r, 1200));
  // 2026-12-08 修：精确匹配「派件费」——hasText 是包含匹配，'加收派件费'排首位会被误选（本次卡壳根因）
  const feeOpts = f.locator('.el-select-dropdown:visible .el-select-dropdown__item');
  const nFee = await feeOpts.count();
  let pjIdx = -1;
  for (let k = 0; k < nFee; k++) {
    const txt = (await feeOpts.nth(k).innerText().catch(() => '')).trim();
    if (txt === '派件费') { pjIdx = k; break; }
  }
  console.log('费用名称候选数:', nFee, '派件费精确项 idx:', pjIdx);
  if (pjIdx >= 0) await feeOpts.nth(pjIdx).click();
  await new Promise(r => setTimeout(r, 2500));
  // 选真「派件费」后看单件小票字段是否出现（联动验证）
  const smallCnt = await dlg.locator('.el-form-item', { hasText: '单件小票' }).count().catch(() => 0);
  const dlgTxt = await dlg.innerText().catch(() => '');
  console.log('选派件费后-小票字段count:', smallCnt, '| dialog含单件小票:', /单件小票/.test(dlgTxt));
  const selInfo = await dlg.locator('.el-select').evaluateAll(els => els.map((e, i) => ({ i, txt: (e.closest('.el-form-item, .el-col, div') || { innerText: '' }).innerText.split('\n')[0].slice(0, 12) }))).catch(() => []);
  console.log('select邻近文本:', JSON.stringify(selInfo));
  await dlg.locator('.el-select').nth(1).click();
  await new Promise(r => setTimeout(r, 1200));
  await f.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: '总部收网点' }).first().click().catch(() => {});
  await new Promise(r => setTimeout(r, 800));
  for (const need of ['适用机构', '寄件区域类型']) {
    try {
      const sel = dlg.locator('xpath=.//div[contains(@class, "el-form-item") or contains(@class, "el-col")][.//text()[contains(., "' + need + '")]]//input').first();
      const cnt = await sel.count();
      console.log(need + ' xpath定位:', cnt);
      if (cnt) {
        await sel.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
        await sel.evaluate(el => { el.scrollIntoView({ block: 'center' }); }).catch(() => {});
        await new Promise(r => setTimeout(r, 500));
        await sel.click({ timeout: 8000, force: true }).catch(async e => {
          console.log(need + ' click失败改dispatch: ' + String(e).slice(0, 30));
          await sel.dispatchEvent('click').catch(() => {});
        });
        await new Promise(r => setTimeout(r, 1500));
        const opts = f.locator('.el-select-dropdown:visible .el-select-dropdown__item');
        const n = await opts.count().catch(() => 0);
        const first = [];
        for (let k = 0; k < Math.min(n, 4); k++) first.push((await opts.nth(k).innerText().catch(() => '')).trim());
        console.log(need + '候选:', first.join('|'));
        if (n) { await opts.first().click(); }
        else if (need === '适用机构') {
          await sel.fill('上海').catch(async () => { await sel.click({ force: true }).catch(() => {}); });
          await new Promise(r => setTimeout(r, 2500));
          const opts2 = f.locator('.el-select-dropdown:visible .el-select-dropdown__item');
          const n2 = await opts2.count().catch(() => 0);
          const texts2 = [];
          for (let k2 = 0; k2 < Math.min(n2, 5); k2++) texts2.push((await opts2.nth(k2).innerText().catch(() => '')).trim().replace(/\n/g, '/'));
          console.log('适用机构搜索上海:', texts2.join('|'));
          if (n2) await opts2.first().click();
        }
        await new Promise(r => setTimeout(r, 800));
      }
    } catch (e) { console.log(need + ' err:', String(e).slice(0, 40)); }
  }
  const netLog = [];
  p.on('request', r => { if (r.url().includes('createBase')) netLog.push(r.postData() || ''); });
  const allNet = [];
  p.on('request', r => { if (r.method() === 'POST' && !/getBaseQuoteList|DictList|CostCode|OrgCode|SettFlow|FirstOrgCode/.test(r.url())) allNet.push(r.url().slice(60, 130)); });
  const allBtns = await dlg.locator('button').allInnerTexts().catch(() => []);
  console.log('dialog按钮:', JSON.stringify(allBtns.slice(0, 12)));
  const dateInputs = await dlg.locator('input[placeholder*="日期"], .el-date-editor input, .el-range-input').all().catch(() => []);
  console.log('日期输入框数:', dateInputs.length);
  if (dateInputs.length >= 2) {
    const fmt = d => d.toISOString().slice(0, 10);
    const now2 = Date.now();
    await dateInputs[0].fill(fmt(new Date(now2 + 86400000 * 60))).catch(async () => {
      await dateInputs[0].click();
      await dateInputs[0].type(fmt(new Date(now2 + 86400000 * 60)));
    });
    await dateInputs[1].fill(fmt(new Date(now2 + 86400000 * 90))).catch(async () => {
      await dateInputs[1].click();
      await dateInputs[1].type(fmt(new Date(now2 + 86400000 * 90)));
    });
    await new Promise(r => setTimeout(r, 1500));
    console.log('日期两格已直填');
  }
  try {
    const range = dlg.locator('.el-date-editor--daterange, .el-date-editor').first();
    if (await range.count()) {
      await range.click();
      await new Promise(r => setTimeout(r, 1500));
      const now = new Date();
      const fmt = d => d.toISOString().slice(0, 10);
      const start = now.getTime() + 86400000 * 60;
      const end = now.getTime() + 86400000 * 90;
      const rInputs = range.locator('.el-range-input');
      if (await rInputs.count()) {
        await rInputs.nth(0).fill(fmt(new Date(start)));
        await rInputs.nth(1).fill(fmt(new Date(end)));
        await rInputs.nth(1).press('Enter');
        await new Promise(r => setTimeout(r, 1200));
        console.log('日期已填6090天窗');
      }
    }
  } catch (e) { console.log('日期填err:', String(e).slice(0, 40)); }
  try {
    const numInp = dlg.locator('input[type="number"]').first();
    if (await numInp.count()) {
      await numInp.fill('1.13');
      console.log('首段单价已填1.13');
    }
  } catch (e) {}
  const saveBtn = dlg.locator('button', { hasText: '保存' }).first();
  const dis = await saveBtn.isDisabled().catch(() => 'unknown');
  console.log('保存按钮disabled:', dis);
  await saveBtn.click({ force: true }).catch(e => console.log('保存点击失败:', String(e).slice(0, 50)));
  await new Promise(r => setTimeout(r, 2000));
  if (!(netLog.length)) {
    await saveBtn.evaluate(el => el.click()).catch(() => {});
    await new Promise(r => setTimeout(r, 3000));
    console.log('原生click后请求数:', netLog.length, 'dialog仍在:', await dlg.count());
  const btnHtml = await saveBtn.evaluate(el => el.outerHTML.slice(0, 300)).catch(() => '(err)');
  console.log('保存按钮HTML:', btnHtml);
  const errNodes = await dlg.locator('[class*=error], .is-error, [aria-invalid=true]').evaluateAll(els => els.slice(0, 8).map(e => String(e.className).slice(0, 30) + '>' + (e.innerText || '').slice(0, 10))).catch(() => []);
  console.log('错误态节点:', JSON.stringify(errNodes));
  }
  await new Promise(r => setTimeout(r, 4000));
  const errMsg = await f.locator('.el-message, .el-form-item__error').allInnerTexts().catch(() => []);
  const redItems = await dlg.locator('.is-error, .el-form-item.is-error').evaluateAll(els => els.map(e => (e.innerText || '').split('\n')[0].slice(0, 12))).catch(() => []);
  console.log('标红字段:', JSON.stringify(redItems.slice(0, 10)));
  console.log('校验提示:', JSON.stringify(errMsg.slice(0, 8)));
  if (!(netLog.length)) {
    const okBtn = dlg.locator('button', { hasText: '确定' }).first();
    if (await okBtn.count()) {
      await okBtn.click({ force: true }).catch(() => {});
      await new Promise(r => setTimeout(r, 2000));
      if (!(netLog.length)) await okBtn.evaluate(el => el.click()).catch(() => {});
      await new Promise(r => setTimeout(r, 3000));
      console.log('点确定后请求数:', netLog.length);
    }
  }
  console.log('createBase 请求体:', netLog[0] ? netLog[0].slice(0, 600) : '(未发出)');
  console.log('点保存后全部POST:', allNet.slice(0, 6).join(' | '));
  await p.screenshot({ path: '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/派件费分章/evidence/ADD_最小填_校验态.png' }).catch(() => {});
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
