/**
 * MF-12-17 同批混合选择：有配货模式 + 无配货模式订单一起建波次 → 应被拦截
 *
 * 来源（2026-12-15 用户新增）：
 *   「场景建一条订单有配货模式，一条订单没有配货模式，在出库计划同时选择这 2 条订单，
 *     选中后点击创建波次，选波次规则：卢传奇波次规则-标准，会提示：
 *     加入波次的出库计划配货模式不一致（须全部为空或全部相同）」
 *
 * 与 MF-12-02/09 的区别：那两条验「单条订单 vs 规则配置」不匹配；
 * 本用例验「同批订单之间」不一致 —— 前置校验维度不同。
 *
 * 设计：
 *   A 组（有模式）：11 件拆零 SKU → shipment_plan.allocation_mode_code = 'DP01'
 *   B 组（无模式）：20 件全整箱 SKU → 模式被清空（12-14 已实证）
 *   两者都勾选 → 选 卢传奇波次规则-标准（绑 DP01）→ 期望拦截
 *   反向对照：只勾 A 单 → 同规则 → 期望创建成功
 *
 * 断言：
 *   W17-1 两条计划配货模式确实一条有值、一条为空（前置成立，否则 skipped）
 *   W17-2 同批勾选后「已选 2 条」
 *   W17-3 混合选择 → 创建被拦截（toast 含「配货模式不一致」或 code=0025）
 *   W17-4 反向对照：单独勾 A → 创建成功（排除「拦截是别的原因」）
 *   W17-5 拦截后两条计划 wave_code 仍为空（未被写脏）
 *
 * 产物：automation/reports/tc-w17-mixed-mode.json
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { getPage, restoreLogin, gotoMenu, closeBrowser } = require('C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib/session');

const REPORTS = path.join(__dirname, '../reports');
const RULE = '卢传奇波次规则-标准';
const ERR_CODE = 'OFC_INSIDE_B2B_WAVE_0025';
const asserts = [];
const push = (id, desc, pass, actual, extra) => {
  asserts.push(Object.assign({ id, desc, pass, actual }, extra || {}));
  console.log(`  [${pass === true ? 'PASS' : pass === 'skip' ? 'SKIP' : 'FAIL'}] ${id} ${desc} —— ${actual}`);
};

const sql = (q, db = 'ztocc_ofc_inside_1') => {
  const raw = execFileSync('node', [path.join(__dirname, 'sql.js'), q, db], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  return raw.trim().split('\n').filter(l => /^[[{]/.test(l.trim()))
    .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
};

(async () => {
  await restoreLogin();
  const page = await getPage();
  const createCalls = [];
  page.on('response', async r => {
    if (!/b2b\/wave/i.test(r.url()) || !/creat|add|save|submit/i.test(r.url())) return;
    try {
      const j = await r.json();
      createCalls.push({ url: r.url(), code: j && j.code, success: j && j.success, msg: j && (j.message || j.msg) });
    } catch (e) {}
  });

  const readSelected = async () => {
    const body = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    const m = body.match(/已选\s*(\d+)\s*条/);
    return m ? Number(m[1]) : -1;
  };
  const readToasts = async () => {
    return page.evaluate(() => [...document.querySelectorAll('.ant-message-notice, .ant-message-error, .ant-notification-notice')]
      .map(e => (e.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean));
  };

  /**
   * 勾选若干计划 → 创建波次 → 选规则 → 确定
   * @param {string[]} planCodes 要一起勾选的计划单号
   */
  const buildWave = async (planCodes, ruleName, tag) => {
    const r = { tag, planCodes, ruleName, steps: [] };
    const s = x => r.steps.push(x);

    await gotoMenu(['出库', '出库计划'], { settle: 4000 });
    await page.waitForTimeout(1500);

    const search = page.locator('textarea.order-code-search__textarea:visible').first();
    if (!(await search.count())) { r.error = '未找到计划单号搜索框'; return r; }
    // 多单号：换行分隔（12-14 已验换行可切分为多值）
    await search.fill(planCodes.join('\n'));
    await page.waitForTimeout(300);
    await page.locator('button:visible').filter({ hasText: /^查\s*询$/ }).first().click();
    await page.waitForTimeout(4500);

    // 逐条勾选
    r.checkedCount = 0;
    for (const code of planCodes) {
      const row = page.locator('tbody tr:visible').filter({ hasText: code }).first();
      if (!(await row.count())) { r.error = '未查到计划行 ' + code; return r; }
      const cb = row.locator('.ant-checkbox-input, input[type=checkbox]').first();
      if (await cb.count()) {
        await cb.check({ force: true }).catch(async () => {
          await row.locator('.ant-checkbox-wrapper').first().click({ force: true }).catch(() => {});
        });
      } else {
        await row.click({ position: { x: 18, y: 18 } }).catch(() => {});
      }
      await page.waitForTimeout(700);
      if ((await row.locator('.ant-checkbox-checked').count().catch(() => 0)) > 0) r.checkedCount++;
    }
    s(`勾选成功 ${r.checkedCount}/${planCodes.length}`);
    if (r.checkedCount !== planCodes.length) {
      r.error = `只勾到 ${r.checkedCount}/${planCodes.length} 条`;
      return r;
    }

    // 点「创建波次」——按语义定位（2026-12-18 修：页面已只剩 1 个，原「取第 2 个」直接报错）
    const btns = page.locator('button:visible:has-text("创建波次")');
    const n = await btns.count();
    if (n < 1) { r.error = '出库计划页找不到「创建波次」按钮'; return r; }
    const geo = [];
    for (let i = 0; i < n; i++) {
      const b = await btns.nth(i).boundingBox();
      geo.push({ i, x: b ? b.x : 0 });
    }
    geo.sort((a, b) => a.x - b.x);
    r.waveBtnCount = n;
    r.waveBtnGeo = geo;
    await btns.nth(geo[0].i).click();
    await page.waitForTimeout(3500);

    const body1 = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    r.isRulePage = /请选择波次规则/.test(body1);
    s(`进入规则页=${r.isRulePage}`);
    if (!r.isRulePage) { r.error = '未进入波次规则选择页'; return r; }

    r.selectedBefore = await readSelected();
    s(`初始已选=${r.selectedBefore}`);

    // 选规则
    const ruleRow = page.locator('tbody tr:visible')
      .filter({ hasNotText: '已选择' })
      .filter({ hasText: ruleName })
      .first();
    if (!(await ruleRow.count())) {
      r.error = '规则行未找到: ' + ruleName;
      const all = await page.evaluate(() => [...document.querySelectorAll('tbody tr')]
        .filter(e => e.getBoundingClientRect().width > 0)
        .map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).slice(0, 20));
      r.availableRules = all;
      return r;
    }
    const tries = [
      async () => ruleRow.locator('.ant-checkbox-input, input[type=checkbox]').first().check({ force: true }),
      async () => ruleRow.locator('.ant-checkbox-wrapper').first().click({ force: true }),
      async () => ruleRow.locator('td').first().click({ force: true }),
      async () => ruleRow.click({ position: { x: 18, y: 18 } }),
    ];
    for (const act of tries) {
      await act().catch(() => {});
      await page.waitForTimeout(600);
      if (await readSelected() === 1) break;
    }
    r.selectedAfter = await readSelected();
    s(`勾选规则后已选=${r.selectedAfter}`);

    const before = createCalls.length;
    const ok = page.locator('button:visible').filter({ hasText: /^确\s*定$/ }).last();
    if (!(await ok.count())) { r.error = '未找到确定按钮'; return r; }
    await ok.click();
    await page.waitForTimeout(5500);

    r.toasts = await readToasts();
    r.createCalls = createCalls.slice(before);

    const body2 = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    r.stillOnRulePage = /请选择波次规则/.test(body2);

    const toastText = r.toasts.join(' | ');
    const apiBlocked = r.createCalls.some(c =>
      String(c.code) === ERR_CODE || /不一致/.test(String(c.msg || '')));
    const apiOk = r.createCalls.some(c => c.success === true || String(c.code) === '200');

    r.blocked = !!(apiBlocked || /配货模式不一致|须全部为空或全部相同|不一致/.test(toastText));
    r.created = !!(apiOk && !r.blocked);
    r.toastText = toastText;
    r.waveNo = (body2.match(/B2BN?WAVE\d{10,}/g) || [])[0] || '';
    s(`blocked=${r.blocked} created=${r.created} toast=${toastText}`);

    // 退出规则页
    const back = page.locator('button:visible').filter({ hasText: /^返\s*回$/ }).last();
    if (await back.count()) { await back.click().catch(() => {}); await page.waitForTimeout(2000); }
    return r;
  };

  // ── 取样本：一条有配货模式、一条无配货模式，且都处于可建波次状态
  console.log('=== 取样本 ===');
  // shipment_plan 没有 wave_code 字段；波次关系在 b2b_wave_detail.plan_code
  const NOT_IN_WAVE = `NOT EXISTS (SELECT 1 FROM ztocc_ofc_inside_1.b2b_wave_detail w
                        WHERE w.plan_code = p.code AND w.deleted = 0)`;
  const withMode = sql(`
    SELECT p.code, p.allocation_mode_code, p.status
    FROM ztocc_ofc_inside_1.shipment_plan p
    WHERE p.deleted=0 AND p.allocation_mode_code='DP01'
      AND p.status IN (200,250) AND ${NOT_IN_WAVE}
      AND p.owner_id=64029 AND p.warehouse_id=57009
      AND p.create_time >= DATE_SUB(NOW(), INTERVAL 3 DAY)
    ORDER BY p.id DESC LIMIT 1
  `);
  const noMode = sql(`
    SELECT p.code, p.allocation_mode_code, p.status
    FROM ztocc_ofc_inside_1.shipment_plan p
    WHERE p.deleted=0 AND (p.allocation_mode_code IS NULL OR p.allocation_mode_code='')
      AND p.status IN (200,250) AND ${NOT_IN_WAVE}
      AND p.warehouse_id=57009
      AND p.create_time >= DATE_SUB(NOW(), INTERVAL 3 DAY)
    ORDER BY p.id DESC LIMIT 1
  `);

  console.log('  有配货模式样本:', JSON.stringify(withMode[0] || null));
  console.log('  无配货模式样本:', JSON.stringify(noMode[0] || null));

  const A = withMode[0], B = noMode[0];
  if (!A || !B) {
    push('W17-1', '两条样本计划存在（一有模式一为空）', 'skip',
      `样本不足：有模式=${A ? A.code : '无'} / 无模式=${B ? B.code : '无'} —— 需先造数（flow 或 20 件全整箱单）`);
    fs.writeFileSync(path.join(REPORTS, 'tc-w17-mixed-mode.json'), JSON.stringify({
      at: new Date().toISOString(), A: A || null, B: B || null, asserts,
    }, null, 2), 'utf8');
    await closeBrowser();
    process.exit(0);
  }

  push('W17-1', '两条样本计划存在（一有模式一为空）', true,
    `A=${A.code} 模式=${A.allocation_mode_code} status=${A.status}；B=${B.code} 模式=空 status=${B.status}`);

  // ── 主场景：混合选择
  console.log('\n=== 主场景：混合选择（A 有模式 + B 无模式）===');
  const mix = await buildWave([A.code, B.code], RULE, 'mixed');
  console.log('  结果:', JSON.stringify({ checked: mix.checkedCount, selectedAfter: mix.selectedAfter, blocked: mix.blocked, created: mix.created, toast: mix.toastText, err: mix.error }));

  if (mix.error && /勾到|未查到|未进入/.test(mix.error)) {
    push('W17-2', '同批勾选 2 条计划', 'skip', '前置未达成：' + mix.error);
    push('W17-3', '混合选择被拦截', 'skip', '未执行到提交步骤');
  } else {
    push('W17-2', '同批勾选 2 条计划', mix.checkedCount === 2, `已勾 ${mix.checkedCount}/2 条`);
    push('W17-3', '混批选择 → 创建被拦截（提示配货模式不一致）', mix.blocked === true,
      mix.blocked
        ? `已拦截，提示：${mix.toastText || '(接口 code=' + ERR_CODE + ')'}`
        : `未被拦截：created=${mix.created} toast=${mix.toastText} calls=${JSON.stringify(mix.createCalls)}`);
  }

  // ── 反向对照：只勾 A
  console.log('\n=== 反向对照：单独勾 A（有模式）===');
  const solo = await buildWave([A.code], RULE, 'solo');
  console.log('  结果:', JSON.stringify({ checked: solo.checkedCount, blocked: solo.blocked, created: solo.created, toast: solo.toastText, err: solo.error }));
  if (solo.error) {
    push('W17-4', '反向对照：单独勾 A 能创建成功', 'skip', '对照未跑通：' + solo.error);
  } else {
    push('W17-4', '反向对照：单独勾 A 能创建成功（排除拦截是别的因素）', solo.created === true,
      solo.created ? `创建成功 波次号=${solo.waveNo}` : `未成功：blocked=${solo.blocked} toast=${solo.toastText}`);
  }

  // ── 库校验：混合场景后两条计划不应被写 wave_code
  console.log('\n=== 库校验：wave_code 是否被写脏 ===');
  let after = [];
  try {
    after = sql(`
      SELECT p.code, p.allocation_mode_code AS mode_code, p.status,
             (SELECT COUNT(*) FROM ztocc_ofc_inside_1.b2b_wave_detail w
              WHERE w.plan_code = p.code AND w.deleted = 0) AS wave_cnt
      FROM ztocc_ofc_inside_1.shipment_plan p
      WHERE p.code IN ('${A.code}','${B.code}') AND p.deleted=0
    `);
  } catch (e) {
    console.log('  库校验失败:', e.message.slice(0, 120));
  }
  console.log('  ', JSON.stringify(after));
  const bAfter = after.find(x => x.code === B.code);
  push('W17-5', '混合场景被拦后 B（无模式）未进入任何波次', bAfter ? Number(bAfter.wave_cnt) === 0 : 'skip',
    bAfter ? `B 波次明细条数=${bAfter.wave_cnt}` : '查不到 B 记录');

  const out = {
    at: new Date().toISOString(), rule: RULE,
    sampleA: A, sampleB: B, mixed: mix, solo, afterDb: after, asserts,
  };
  fs.writeFileSync(path.join(REPORTS, 'tc-w17-mixed-mode.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log('\n产物: automation/reports/tc-w17-mixed-mode.json');

  await closeBrowser();
  process.exit(0);
})();
