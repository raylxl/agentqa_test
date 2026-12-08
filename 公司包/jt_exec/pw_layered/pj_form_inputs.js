/**
 * pj_form_inputs.js — dump 新增报价 dialog 的全部 input（placeholder/type/class）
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
  const inputs = await dlg.locator('input').evaluateAll(els => els.map(e => ({ ph: e.getAttribute('placeholder') || '', type: e.type || '' }))).catch(() => []);
  console.log('dialog inputs:', JSON.stringify(inputs.slice(0, 40)));
  await dlg.locator('input[placeholder="请输入报价名称"]').first().fill('PJTEST-A1-探测');
  const firstSel = dlg.locator('.el-select').first();
  await firstSel.click().catch(() => {});
  await new Promise(r => setTimeout(r, 1200));
  const pjOpt = f.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: '派件费' }).first();
  await pjOpt.click().catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  const netLog2 = [];
  p.on('request', r => { if (r.url().includes('phecda') && !/getBaseQuoteList|getBasicDictList|getCostCodeList|getOrgCode|getSettFlow/.test(r.url())) netLog2.push(r.method() + ' ' + r.url().slice(60, 140) + ' body=' + (r.postData() || '').slice(0, 200)); });
  const saveBtn = dlg.locator('.el-dialog__footer button, button:has-text("确定"), button:has-text("保存")').last();
  await saveBtn.click().catch(e => console.log('save click err:', e.message.slice(0, 40)));
  await new Promise(r => setTimeout(r, 5000));
  console.log('保存请求:', netLog2.slice(0, 4).join(' ||| '));
  await p.screenshot({ path: '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/派件费分章/evidence/ADD_半填保存_抓接口.png' }).catch(() => {});
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
