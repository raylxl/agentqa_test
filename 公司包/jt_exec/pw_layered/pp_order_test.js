/**
 * 最后一块拼图：新增弹框「先选结算流向，再选费用名称」能否形成非法组合？
 * 若可以 → 册的前置完全可构造（只是操作顺序问题），189 处无需改
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), cases: [] };

async function openSelect(fr, idx) {
  await fr.evaluate(() => document.body.click()).catch(() => {});
  await sleep(400);
  await fr.evaluate((i) => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => {
      const st = getComputedStyle(d);
      return st.display !== 'none' && ['新增', '编辑'].includes((d.querySelector('.el-dialog__title')?.innerText || '').trim());
    });
    if (!dlg) return;
    const list = dlg.querySelectorAll('.el-select');
    if (list[i]) (list[i].querySelector('.el-input__inner, input') || list[i]).click();
  }, idx);
  await sleep(1600);
}
async function opts(fr) {
  return await fr.evaluate(() => {
    const out = [];
    document.querySelectorAll('.el-select-dropdown').forEach(d => {
      const st = getComputedStyle(d), r = d.getBoundingClientRect();
      if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0) return;
      d.querySelectorAll('.el-select-dropdown__item').forEach(li => { const t = (li.innerText || '').trim(); if (t) out.push(t); });
    });
    return Array.from(new Set(out));
  });
}
async function pick(fr, tx) {
  return await fr.evaluate((t) => {
    let hit = false;
    document.querySelectorAll('.el-select-dropdown').forEach(d => {
      const st = getComputedStyle(d);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      d.querySelectorAll('.el-select-dropdown__item').forEach(li => { if ((li.innerText || '').trim() === t) { li.click(); hit = true; } });
    });
    return hit;
  }, tx);
}
async function curVals(fr) {
  return await fr.evaluate(() => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => {
      const st = getComputedStyle(d);
      return st.display !== 'none' && ['新增', '编辑'].includes((d.querySelector('.el-dialog__title')?.innerText || '').trim());
    });
    if (!dlg) return null;
    const s = dlg.querySelectorAll('.el-select');
    return { fee: s[0] ? (s[0].innerText || '').trim() : null, flow: s[1] ? (s[1].innerText || '').trim() : null };
  });
}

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
  if (!fr) { console.error('FRAME_NOT_FOUND'); process.exit(2); }

  // ===== 用例1：先选 结算流向=总部收操作仓，再选 费用名称=业务管理费 =====
  await fr.locator('button', { hasText: '新增' }).first().click({ timeout: 15000 });
  await sleep(3500);
  console.log('弹框已开');

  // 步骤1：打开 结算流向(idx=1)，先看默认全部选项
  await openSelect(fr, 1);
  const flowAll = await opts(fr);
  console.log('【顺序B】先开结算流向，默认选项:', JSON.stringify(flowAll));
  R.cases.push({ order: '先流向', flowDefaultOptions: flowAll });

  // 选 总部收操作仓
  const pickedFlow = await pick(fr, '总部收操作仓');
  await sleep(1500);
  console.log('  选 总部收操作仓:', pickedFlow);
  let cur = await curVals(fr);
  console.log('  当前值:', JSON.stringify(cur));

  // 步骤2：再打开 费用名称(idx=0)，看选项
  await openSelect(fr, 0);
  const feeOpts = await opts(fr);
  console.log('  再开费用名称，选项:', JSON.stringify(feeOpts));
  const pickedFee = await pick(fr, '业务管理费');
  await sleep(1500);
  cur = await curVals(fr);
  console.log('  选 业务管理费 后当前值:', JSON.stringify(cur));

  const comboB = cur;
  R.cases[R.cases.length - 1].result = comboB;
  R.cases[R.cases.length - 1].illegalReachable = comboB && comboB.fee === '业务管理费' && comboB.flow === '总部收操作仓';
  console.log('\n>>> 顺序B（先流向后费用）结果:', JSON.stringify(comboB), '非法组合可达=', R.cases[R.cases.length - 1].illegalReachable);

  await page.keyboard.press('Escape').catch(() => {});
  await sleep(1500);

  fs.writeFileSync('/tmp/pp_order_test.json', JSON.stringify(R, null, 2));
  console.log('\n=== 结论 ===');
  console.log(R.cases[R.cases.length - 1].illegalReachable
    ? '✅ 非法组合可通过「先选流向再选费用名称」构造 → 册前置可达，189 处无需改'
    : '❌ 联动为硬约束，非法组合确实不可达');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
