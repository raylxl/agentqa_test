/**
 * pj_ui_edit_save.js — UI 打开 D3A 编辑→点保存：抓 update 请求体（全字段模型）+ 验证能否补齐后过审
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 18; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) {
      if (fr.url().includes('basePrice1')) {
        const n = await fr.locator('button:has-text("查询")').count().catch(() => 0);
        if (n) { f = fr; break; }
      }
    }
    if (f) break;
  }
  const bodies = [];
  p.on('request', r => {
    if (/quote\/(create|update|save|modify)/i.test(r.url()) && !/List|Pass|Refuse|delete|History/i.test(r.url())) {
      bodies.push(r.url().slice(50, 110) + ' :: ' + (r.postData() || '').slice(0, 300));
    }
  });
  const visInputs = f.locator('input:visible');
  const nVis = await visInputs.count().catch(() => 0);
  console.log('可见input数:', nVis);
  let nameInp = null; let second = null;
  for (let i = 0; i < Math.min(nVis, 6); i++) {
    const ph = await visInputs.nth(i).getAttribute('placeholder').catch(() => '');
    console.log('  input' + i + ' ph=' + ph);
    if (ph && /报价名称/.test(ph)) { nameInp = visInputs.nth(i); break; }
  }
  if (!nameInp) {
    for (let i = 0; i < Math.min(nVis, 4); i++) {
      const ph2 = await visInputs.nth(i).getAttribute('placeholder').catch(() => '');
      if (ph2 === '请输入') { if (!nameInp) nameInp = visInputs.nth(i); else second = visInputs.nth(i); }
    }
  }
  if (second) nameInp = second;
  if (!nameInp && nVis > 1) nameInp = visInputs.nth(1);
  if (nameInp) await nameInp.fill('PJTEST-D3A').catch(e => console.log('fill err', String(e).slice(0, 40)));
  await f.locator('button:has-text("查询")').first().click().catch(() => {});
  await new Promise(r => setTimeout(r, 4000));
  const row = f.locator('.el-table__body tr', { hasText: 'D3A' }).first();
  const rowTxt = await row.innerText().catch(() => '(无行)');
  console.log('D3A行:', rowTxt.replace(/\n/g, '|').slice(0, 150));
  const rowBtns = await row.locator('button').allInnerTexts().catch(() => []);
  console.log('行按钮:', JSON.stringify(rowBtns.slice(0, 8)));
  const editBtn = row.locator('button:has-text("编辑")').first();
  if (await editBtn.count()) {
    await editBtn.click().catch(e => console.log('编辑点击 err', String(e).slice(0, 40)));
    await new Promise(r => setTimeout(r, 6000));
    const dlgs = await f.locator('.el-overlay.el-modal-dialog').allInnerTexts().catch(() => []);
    console.log('编辑后dialogs:', JSON.stringify(dlgs.map(d => d.slice(0, 30))));
    const dlg = f.locator('.el-overlay.el-modal-dialog').filter({ hasText: '编辑报价' }).first();
    const saveBtn = dlg.locator('button', { hasText: '保存' }).first();
    const dlgBtns = await dlg.locator('button').allInnerTexts().catch(() => []);
    console.log('编辑dlg按钮:', JSON.stringify(dlgBtns.slice(0, 8)));
    if (await dlg.count() && await saveBtn.count()) {
      await saveBtn.click({ force: true }).catch(() => {});
      await new Promise(r => setTimeout(r, 2000));
      if (!bodies.length) await saveBtn.evaluate(el => el.click()).catch(() => {});
      await new Promise(r => setTimeout(r, 5000));
    } else { console.log('编辑抽屉/保存钮未找到'); }
  } else { console.log('D3A 行编辑按钮未找到'); }
  console.log('捕获保存请求:', bodies.length ? bodies.join('\n').slice(0, 700) : '(无)');
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 50)); process.exit(1); });
