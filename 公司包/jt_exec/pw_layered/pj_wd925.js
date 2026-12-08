/**
 * pj_wd925.js — 运单 925000001475 探底：计算页输运单号→查带出的单件小票标识
 * 解锁面：UI-01（带出）/UI-02（手改计算）+ 匹配章可参照的运单实态
 */
const PPL = require('./pj_exec_lib.js');
(async () => {
  const S = await PPL.setup({ purpose: '运单925探底' });
  await S.page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/quoteCalcNew', { timeout: 30000, waitUntil: 'domcontentloaded' }).catch(() => {});
  let f = null;
  for (let w = 0; w < 18; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of S.page.frames()) {
      if (fr.url().includes('quoteCalcNew')) { f = fr; break; }
    }
    if (f) {
      const t = await f.evaluate(() => document.body ? document.body.innerText.slice(0, 300) : '').catch(() => '');
      if (/单件小票/.test(t)) break;
    }
  }
  if (!f) { console.log('计算页 frame 未就绪'); process.exit(0); }
  console.log('frame URL:', f.url().slice(0, 70));
  const fullTxt = await f.evaluate(() => document.body ? document.body.innerText.slice(0, 800) : '').catch(() => '');
  console.log('筛行:', String(fullTxt).split('\n').filter(l => /小票|运单|直发/.test(l)).slice(0, 10).join(' ⏎ '));
  const pairs = await f.evaluate(() => {
    const out = [];
    document.querySelectorAll('label, [class*=label], [class*=Label]').forEach(lb => {
      const t2 = (lb.textContent || '').trim().slice(0, 14);
      if (!t2) return;
      const host = lb.closest('.el-form-item, .el-col, div');
      if (!host) return;
      const inp = host.querySelector('input, textarea');
      if (inp) out.push({ label: t2, ph: inp.getAttribute('placeholder') || '' });
    });
    return out.slice(0, 30);
  }).catch(() => []);
  console.log('label-input:', JSON.stringify(pairs.filter(x => /小票|运单|直发/.test(x.label))));
  const netLog = [];
  const respLog = {};
  S.page.on('request', r => { if (r.url().includes('phecda')) netLog.push(r.method() + ' ' + r.url().slice(0, 100)); });
  S.page.on('response', async r => {
    if (r.url().includes('getEwbInfo') || r.url().includes('getWay')) {
      try { respLog[r.url().slice(60, 110)] = (await r.text()); } catch (e) {}
    }
  });
  let wdInput = f.locator('input[placeholder="回车获取运单数据"]').first();
  if (!(await wdInput.count())) {
    const cand = f.locator('input[placeholder*="运单"]').first();
    if (await cand.count()) wdInput = cand;
  }
  if (!wdInput) { console.log('运单号输入框未定位'); process.exit(0); }
  await wdInput.click();
  await wdInput.evaluate(el => { el.value = ''; });
  await wdInput.type('925000001475', { delay: 80 });
  await new Promise(r => setTimeout(r, 1000));
  await wdInput.press('Enter');
  await new Promise(r => setTimeout(r, 5000));
  const qBtn = f.locator('button:has-text("查询")').first();
  if (await qBtn.count()) { await qBtn.click().catch(() => {}); }
  await new Promise(r => setTimeout(r, 8000));
  let small = null;
  const forId = await f.locator('label:has-text("单件小票")').first().getAttribute('for').catch(() => null);
  if (forId) { const c = f.locator('#' + forId); if (await c.count()) small = c; }
  if (!small) {
    const c2 = f.locator('xpath=//label[contains(., "单件小票")]/following::div[contains(@class, "el-select")][1]//input').first();
    if (await c2.count()) small = c2;
  }
  const selTexts = await f.evaluate(() => {
    const out = [];
    document.querySelectorAll('label').forEach(lb => {
      const t2 = (lb.textContent || '').trim();
      if (!t2) return;
      const scope = lb.parentElement;
      if (!scope) return;
      const inp = scope.querySelector('input');
      out.push({ label: t2.slice(0, 10), val: inp ? inp.value : '', ph: inp ? (inp.getAttribute('placeholder') || '') : '' });
    });
    return out.filter(x => x.label);
  }).catch(() => []);
  console.log('label-值枚举:', JSON.stringify(selTexts));
  if (small && await small.count()) {
    const v = await small.inputValue().catch(() => '(读值失败)');
    console.log('带出后单件小票值:', JSON.stringify(v));
  } else {
    const body2 = await f.evaluate(() => document.body.innerText.slice(0, 900)).catch(() => '');
    const lines = String(body2).split('\n').filter(l => /小票|运单|重量|件数/.test(l)).slice(0, 10);
    console.log('控件未定位；相关行:', lines.join(' ⏎ '));
  }
  await S.page.screenshot({ path: '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/派件费分章/evidence/UI01_925000001475_带出.png' }).catch(() => {});
  console.log('网络请求(后10条):', netLog.slice(-10).join(' | '));
  console.log('运单响应全文:', JSON.stringify(respLog));
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });
