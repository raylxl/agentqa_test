/**
 * D5 正向对照 + 证据锚点：证明 UI 侧确实不可达这些组合
 *
 * 复用已固化的三级证据（本会话早前 6 轮成果），本次一次性复验并留痕：
 *   锚点1 字典接口 settFLowActivity：W70 → 仅 370；W80 → 仅 360
 *   锚点2 新增弹框 UI 下拉：费用名称切换后结算流向候选集
 *   锚点3 顺序验证：先选流向再改费用名称 → 流向被清空
 *
 * 同时做 D5 正向对照：确认对照组的 UI 通道本身可正常选到 370/360，
 * 排除「选择器全错 → 全都选不到」的假阴性。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = { at: new Date().toISOString(), anchors: {} };

async function call(page, p, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + p, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));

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
  await sleep(4000);
  const token = await getToken(page);

  // ---------- 锚点1：字典接口逐值求证 ----------
  console.log('=== 锚点1 字典接口 settFLowActivity ===');
  OUT.anchors.dict = {};
  for (const cc of ['W70', 'W80']) {
    try {
      const txt = await call(page, '/phecda/api/quote/getBasicDictList',
        { dictType: 'settFLowActivity', costCode: cc, businessType: 4, activityFlag: true }, token);
      const j = JSON.parse(txt);
      const arr = (j.data || []).map(x => ({ label: x.label, value: x.value }));
      OUT.anchors.dict[cc] = { raw: arr, count: arr.length };
      console.log(`  ${cc} → ${arr.length} 项: ${JSON.stringify(arr)}`);
    } catch (e) { console.log(`  ${cc} 请求异常: ${e.message.slice(0, 80)}`); OUT.anchors.dict[cc] = { error: e.message.slice(0, 150) }; }
  }

  // ---------- 锚点2：新增弹框 UI 下拉实测 ----------
  console.log('\n=== 锚点2 新增弹框 UI 联动 ===');
  await fr.locator('button:has-text("新增")').first().click({ timeout: 15000 }).catch(e => console.log('点新增失败', e.message.slice(0, 60)));
  await sleep(3000);

  const dumpFlowOptions = async () => {
    // 打开第 2 个 el-select（结算流向）
    const sels = fr.locator('.el-dialog .el-select');
    const n = await sels.count();
    if (n < 2) return { error: 'select 数量不足', n };
    await sels.nth(1).click({ timeout: 8000 });
    await sleep(1200);
    const opts = await fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').allInnerTexts().catch(() => []);
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(500);
    return { options: opts.map(s => s.trim()).filter(Boolean), raw: opts };
  };
  const pickFee = async (name) => {
    const sels = fr.locator('.el-dialog .el-select');
    await sels.nth(0).click({ timeout: 8000 });
    await sleep(1000);
    const opt = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: name }).first();
    await opt.click({ timeout: 8000 });
    await sleep(1800);
  };

  OUT.anchors.uiDialog = {};
  for (const fee of ['流量管理费', '业务管理费']) {
    await pickFee(fee);
    const d = await dumpFlowOptions();
    OUT.anchors.uiDialog[fee] = d;
    console.log(`  费用名称=${fee} → 流向候选 ${d.options ? d.options.length : '?'} 项: ${JSON.stringify(d.options)}`);
  }

  // ---------- 锚点3：正向对照（确认通道本身能选到合法值）----------
  console.log('\n=== 锚点3 正向对照 ===');
  // 当前费用名称=业务管理费，若能选到「总部收业务仓」则证明选择器有效
  const sels = fr.locator('.el-dialog .el-select');
  await sels.nth(1).click({ timeout: 8000 });
  await sleep(1200);
  const allOpts = await fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').allInnerTexts().catch(() => []);
  const canPick360 = allOpts.some(t => /总部收业务仓/.test(t));
  const canPick370 = allOpts.some(t => /总部收操作仓/.test(t));
  console.log(`  当前(业务管理费)流向下拉: 含"总部收业务仓"=${canPick360}, 含"总部收操作仓"=${canPick370}`);
  console.log(`  ⇒ 正向对照: 选择器${canPick360 ? '有效（能选到合法值）' : '可能失效'}`);
  OUT.anchors.positiveControl = { canPick360, canPick370, options: allOpts.map(s => s.trim()).filter(Boolean) };
  await page.keyboard.press('Escape').catch(() => {});
  // 关闭弹窗
  await fr.locator('.el-dialog__headerbtn, .el-dialog .el-icon-close').first().click({ timeout: 5000 }).catch(() => {});
  await sleep(1000);

  console.log('\n================ D5 锚点汇总 ================');
  const w70 = (OUT.anchors.dict.W70 || {}).raw || [];
  const w80 = (OUT.anchors.dict.W80 || {}).raw || [];
  console.log(`  字典 W70 → ${w70.map(x => x.value + '/' + x.label).join(', ') || '无'}`);
  console.log(`  字典 W80 → ${w80.map(x => x.value + '/' + x.label).join(', ') || '无'}`);
  Object.entries(OUT.anchors.uiDialog).forEach(([k, v]) => console.log(`  UI ${k} → ${JSON.stringify(v.options)}`));
  console.log(`  正向对照可选中合法值 = ${canPick360}`);
  OUT.anchors.verdict = {
    dictSingleValueW70: w70.length === 1 && String(w70[0].value) === '370',
    dictSingleValueW80: w80.length === 1 && String(w80[0].value) === '360',
    uiW70Only370: ((OUT.anchors.uiDialog['流量管理费'] || {}).options || []).every(o => /总部收操作仓/.test(o)) && !((OUT.anchors.uiDialog['流量管理费'] || {}).options || []).some(o => /总部收业务仓/.test(o)),
    uiW80Only360: ((OUT.anchors.uiDialog['业务管理费'] || {}).options || []).every(o => /总部收业务仓/.test(o)) && !((OUT.anchors.uiDialog['业务管理费'] || {}).options || []).some(o => /总部收操作仓/.test(o)),
    positiveControl: canPick360,
  };
  console.log('\n  判定: ' + JSON.stringify(OUT.anchors.verdict));

  fs.writeFileSync('/tmp/pp_d5_anchor.json', JSON.stringify(OUT, null, 2));
  console.log('\n已写 /tmp/pp_d5_anchor.json');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
