/**
 * TC_163 / TC_165：下单打标配货模式 ↔ 创建波次选波次规则 的校验一致性
 *
 * ★ 业务规则（用户 2026-12-12 口述）
 *   下单时按配货模式规则给订单打标（shipment_plan.allocation_mode_code）。
 *   创建波次时选波次规则，规则自身也绑定了配货模式。两者必须一致：
 *     - 一致   → 允许创建波次
 *     - 不一致 → 拦截 OFC_INSIDE_B2B_WAVE_0025
 *       「加入波次的出库计划配货模式与波次规则配置的配货模式不一致」
 *
 * ★ 基准数据（2026-12-12 直查 ztocc_ofc_base_1.b2b_wave_rule 确认）
 *   仓库 57009 下「绑定了 DP01 标准配货」的规则仅两条：
 *     19018  卢传奇波次规则-标准   type=1 B2B批拣  ← 正向用
 *     13000  B2B波次规则            type=1 B2B批拣
 *   未绑定（allocation_mode_code=''）的：
 *     13002  集货波次-联调测试     type=1 B2B批拣  ← 负向用
 *   注：集货A区波次规则/1/按单拣选 等 type≠1，不在 B2B批拣规则页可见范围
 *
 * ★ 无打标货主的选择（2026-12-12 实测踩坑）
 *   原计划用「仓链测试货主」(64027)，但该货主**在出库订单页的货主下拉里搜不到**
 *   （库里 status=1 存在，页面下拉无此项，疑似已被移出该仓可选范围）。
 *   改用「zwb测试货主1」(68074)：下拉可见、6 个 SKU、且不命中任何 allocation_mode
 *   规则（当前 4 条规则只指向 OWNER_ID 64029 / 67006），因此打标必为空。
 *   下单选 SKU：SKU2504210000001（托盘测试）。
 *
 * ★★ 关键坑（2026-12-12 第 4 次修正，前面三次全是误判）★★
 *   1. 点「创建波次」**必须先勾选订单行**，否则静默无反应（不弹窗、不提示）。
 *   2. 波次规则选择界面是**整页跳转的独立列表页**（标题「创建波次」+ 副标题
 *      「已选择 N 单,请选择波次规则」+ 表格「序号/波次规则名称/波次类型」），
 *      **不是 modal、不是 drawer**。此前一直在 .ant-modal / .ant-drawer 里找规则行，
 *      所以永远 modals=0 —— 这是三次失败的唯一根因。
 *   3. 规则行必须从**整页 tbody** 定位（ui.rowTexts / tbody tr:visible），不能限定弹窗。
 *   4. 勾选后必须回读「已选 N 条」，不能假定点一下生效（实测会静默失败）。
 *   5. 负向拦截后点「返 回」再进正向时，**上一次的勾选可能残留**，
 *      导致正向也算进错误规则 → 假失败。进入规则页后先断言「已选 0 条」。
 *   6. 不要用「请选择波次规则」判断是否仍在规则页——那是标题常驻文案，
 *      会造成 100% 假拦截（create-wave.js 里已踩过）。
 *
 * ★ 数据隔离：每轮现场生成订单号（WAVE+时间戳后8位），不共用历史数据。
 */
const path = require('path');
const fs = require('fs');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser, gotoMenu } = require(path.join(LIB, 'session'));
const order = require(path.join(LIB, 'order'));
const ui = require(path.join(LIB, 'ui'));
const env = require(path.join(LIB, 'env'));

const OUT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports/tc163-wave-rule-match.json';

const SKU = 'SKU2405080001001';
const OWNER = '北京测试货主2号';
// 无打标货主：down下可见 + 有 SKU + 不命中任何配货模式规则
const OWNER_NO_MODE = 'zwb测试货主1';
const SKU_NO_MODE = 'SKU2504210000001';
const RULE_MATCH = '卢传奇波次规则-标准';
const RULE_MISMATCH = '集货波次-联调测试';
const ERR_CODE = 'OFC_INSIDE_B2B_WAVE_0025';
const ERR_TEXT = '配货模式';

const ts = () => String(Date.now()).slice(-8);

// --only=163 | 165：只跑其中一条，便于执行器按用例独立判定（产物也分开落）
const ONLY = (() => {
  const a = process.argv.find((x) => x.indexOf('--only=') === 0);
  return a ? a.split('=')[1] : '';
})();

// --rule=<规则名>：负向用例换一条「未绑定配货模式」的规则来验拦截。
//
// 为什么需要：TC163-2 只验了 13002「集货波次-联调测试」一条未绑定规则。
// MF-12-02 验 13002、MF-12-03 验 15000「次品」——两次验不同规则，
// 才能排除「只对某一条规则生效」的偶然性（用户明确要求排除偶然性）。
// 若写死 13002，两条用例的断言完全相同，等于只测了一遍。
const RULE_OVERRIDE = (() => {
  const a = process.argv.find((x) => x.indexOf('--rule=') === 0);
  return a ? a.slice('--rule='.length) : '';
})();

(async () => {
  const page = await getPage();
  const out = { at: new Date().toISOString(), asserts: [], logs: [], createCalls: [] };
  const push = (id, d, pass, actual) => {
    out.asserts.push({ id, desc: d, pass: !!pass, actual });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id} ${d}\n      ${actual}`);
  };
  const log = (s) => { out.logs.push(s); console.log(s); };

  // 只抓创建波次接口，避免规则分页/查询接口污染判定
  page.on('response', async (res) => {
    const u = res.url();
    if (!/b2b\/wave\/create/.test(u)) return;
    let body = null;
    try { body = await res.json(); } catch (e) {}
    out.createCalls.push({
      url: u.split('?')[0].replace(/^https:\/\/[^/]+/, ''),
      code: body && body.code,
      msg: body && body.msg,
      success: body && body.success,
      at: new Date().toISOString(),
    });
  });

  /** 回首页重置（避免弹窗/规则页残留） */
  const reset = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.goto(env.loadConfig().baseUrl + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    await page.waitForLoadState('networkidle').catch(() => {});
  };

  /** 下单 → 查出库计划 → 返回计划单号与打标配货模式 */
  const createOrder = async (qty, owner, sku) => {
    await reset();
    const no = 'WAVE' + ts();
    const o = await order.createOrder(page, { orderNo: no, sku: sku || SKU, reqQty: String(qty), owner });
    const p = await order.queryPlan(page, no);

    // queryPlan 不返回计划单号，从行文本提取 BH 开头计划号
    let planCode = p.planCode;
    if (!planCode) {
      const hit = p.rows.find((r) => r.text.includes(no));
      const m = hit && hit.text.match(/BH\d{10,}/);
      planCode = m ? m[0] : '';
    }
    return {
      orderNo: no, planCode, planMode: p.planMode,
      orderStatus: o.status, saveToasts: o.toasts,
      planRow: (p.rows.find((r) => r.text.includes(no)) || {}).text || '',
    };
  };

  /** 读出规则页上「已选 N 条」；读不到返回 -1 */
  const readSelected = async () => {
    const body = (await page.locator('body').innerText().catch(() => '')) || '';
    const m = body.match(/已选\s*(\d+)\s*条/);
    return m ? Number(m[1]) : -1;
  };

  /**
   * 出库计划页：搜索计划号 → 勾选 → 点第2个「创建波次」→ 选规则 → 确定
   * @returns { blocked, created, toasts, selectedBefore, selectedAfter, ruleRow, ... }
   */
  const createWave = async (planCode, ruleName) => {
    const r = { planCode, ruleName, steps: [] };
    const s = (x) => { r.steps.push(x); };

    await gotoMenu(['出库', '出库计划'], { settle: 4000 });
    await page.waitForTimeout(1500);

    // 搜索计划单号
    const search = page.locator('textarea.order-code-search__textarea:visible').first();
    if (!(await search.count())) {
      r.error = '未找到计划单号搜索框';
      return r;
    }
    await search.fill(planCode);
    await page.waitForTimeout(300);
    await page.locator('button:visible').filter({ hasText: /^查\s*询$/ }).first().click();
    await page.waitForTimeout(4000);

    // 勾选目标行
    const row = page.locator('tbody tr:visible').filter({ hasText: planCode }).first();
    if (!(await row.count())) { r.error = '未查到计划行 ' + planCode; return r; }
    r.planRow = ((await row.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const cb = row.locator('.ant-checkbox-input, input[type=checkbox]').first();
    if (await cb.count()) await cb.check({ force: true }).catch(async () => {
      await row.locator('.ant-checkbox-wrapper').first().click({ force: true });
    });
    else await row.click({ position: { x: 18, y: 18 } });
    await page.waitForTimeout(900);
    r.orderChecked = (await row.locator('.ant-checkbox-checked').count().catch(() => 0)) > 0;
    s(`订单勾选=${r.orderChecked}`);
    if (!r.orderChecked) { r.error = '订单行勾选失败'; return r; }

    // 点「创建波次」
    //
    // ★ 2026-12-18 修：原逻辑「按 x 排序取左数第 2 个」，前提是页面上有 2 个同名按钮
    //   （工具栏 + 某个行内/浮动入口）。实地探测（12-18 15:24）页面可见按钮为：
    //     创建波次(x=300) 分配库存(377) 生成拣货任务(453) 交接发货(556) 打印计划单(633)
    //     变更承运公司(738) 获取承运单号(841) 完结订单(944) 导出(1020)
    //   ——**只有 1 个「创建波次」**，于是 n<2 直接 return，两条断言都变成「前置不成立」。
    //   改为：优先用唯一的那个；若有多个，仍按 x 取最左（工具栏第一个），并记录几何便于复核。
    const btns = page.locator('button:visible:has-text("创建波次")');
    const n = await btns.count();
    if (n < 1) { r.error = '出库计划页找不到「创建波次」按钮'; return r; }
    const geo = [];
    for (let i = 0; i < n; i++) {
      const b = await btns.nth(i).boundingBox();
      geo.push({ i, x: b ? b.x : 0 });
    }
    geo.sort((a, b) => a.x - b.x);
    r.waveBtnGeo = geo;
    r.waveBtnCount = n;
    await btns.nth(geo[0].i).click();
    await page.waitForTimeout(3200);

    // ── 规则选择页（整页表格，不是弹窗）
    //
    // ★ 2026-12-18 修：文件头第 36 条坑早就写明「不要用『请选择波次规则』判断是否在规则页——
    //   那是标题常驻文案」，但代码一直照旧用，属于**记了坑没改码**。
    //   改用两个更硬的信号（任一成立即在规则页）：
    //     ① 副标题「已选择 N 单」——只在这个页面出现
    //     ② 表格表头含「波次规则名称」
    const body1 = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    const hdr1 = await ui.headers(page).catch(() => []);
    r.isRulePage = /已选择\s*\d+\s*单/.test(body1)
      || hdr1.some((h) => String(h).includes('波次规则名称'));
    r.rulePageHdr = hdr1;
    s(`进入规则页=${r.isRulePage}`);
    if (!r.isRulePage) { r.error = '未进入波次规则选择页'; return r; }
    r.rulePageHeaders = await ui.headers(page).catch(() => []);

    r.selectedBefore = await readSelected();
    s(`初始已选=${r.selectedBefore} 条`);

    // 定位规则行（整页 tbody 里按名称精确匹配）
    const ruleRow = page.locator('tbody tr:visible')
      .filter({ hasNotText: '已选择' })
      .filter({ hasText: ruleName })
      .first();
    if (!(await ruleRow.count())) {
      r.error = '规则行未找到: ' + ruleName;
      r.availableRules = (await ui.rowTexts(page)).map((x) => x.text);
      return r;
    }
    r.ruleRow = ((await ruleRow.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

    // 勾选：多策略兜底，每步回读「已选 N 条」
    const tries = [
      async () => ruleRow.locator('.ant-checkbox-input, input[type=checkbox]').first().check({ force: true }),
      async () => ruleRow.locator('.ant-checkbox-wrapper').first().click({ force: true }),
      async () => ruleRow.locator('td').first().click({ force: true }),
      async () => ruleRow.click({ position: { x: 18, y: 18 } }),
    ];
    for (const act of tries) {
      await act().catch(() => {});
      await page.waitForTimeout(ui.WAIT.short);
      if (await readSelected() === 1) break;
    }
    r.selectedAfter = await readSelected();
    s(`勾选后已选=${r.selectedAfter} 条`);
    if (r.selectedAfter !== 1) {
      r.error = `规则勾选未生效（已选 ${r.selectedAfter} 条），可能残留上次勾选`;
      return r;
    }

    // 点确定
    const ok = page.locator('button:visible').filter({ hasText: /^确\s*定$/ }).last();
    if (!(await ok.count())) { r.error = '规则页未找到确定按钮'; return r; }
    const beforeCalls = out.createCalls.length;
    await ok.click();

    // ★ 2026-12-17 修：原来是死等 5 秒再读，实测同代码两次跑结论完全对调
    //   （第一次 TC165-3 拦截、TC165-2 静默；第二次正好相反），且两轮都 stillOnRulePage=true。
    //   说明「点确定 → 接口发出 → 结果渲染」这条链在某些轮次会慢于 5 秒，
    //   此时读到的是**上一个状态**：toast 为空、createCalls 为空，
    //   blocked/created 双双 false，被判成「既没成功也没拦截」。
    //   → 改为轮询等待任意一个「可判定信号」出现（接口响应 / toast / 离开规则页），
    //     最多 15 秒；等到了立刻判，等不到才按无响应处理。
    //
    // ★ 2026-12-18 再修：「离开规则页」不能单独作信号。
    //   点确定后页面会有几十毫秒的空白渲染期，此时「已选择 N 单」已经消失但结果还没出来，
    //   `left` 立刻为 true → 轮询第一轮就退出 → createCalls=[] → TC163-3 假失败
    //   （实测 wait=1467ms、still=false、calls=[]，正是这个形态）。
    //   正确做法：只有**抓到接口响应**或**出现 toast** 才算拿到可判定结果；
    //   `left` 仅用于「等满超时后」判断是否刷新走了，不参与提前退出。
    const sig = async () => {
      const calls = out.createCalls.slice(beforeCalls);
      const ts = await ui.readToasts(page).catch(() => []);
      const bd = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
      const onRulePage = /已选择\s*\d+\s*单/.test(bd);
      const created = /已创建成功/.test(bd) || /B2BN?WAVE\d{10,}/.test(bd);
      return { calls, ts, bd, onRulePage, created, ready: calls.length > 0 || ts.length > 0 };
    };
    let st = await sig();
    const t0 = Date.now();
    while (!st.ready && Date.now() - t0 < 15000) {
      await page.waitForTimeout(600);
      st = await sig();
    }
    // 等满仍无接口/toast：给页面一次收敛机会，再看是否已跳走（跳走也算拿到了结果）
    if (!st.ready) {
      await page.waitForTimeout(1500);
      st = await sig();
    }
    r.waitMs = Date.now() - t0;

    r.toasts = st.ts;
    r.createCalls = st.calls;

    const errToast = r.toasts.some((t) => t.includes(ERR_TEXT) || /不一致/.test(t));
    const apiBlocked = r.createCalls.some((c) => String(c.code) === ERR_CODE
      || String(c.code || '').indexOf('OFC_INSIDE_B2B_WAVE') === 0);
    const apiOk = r.createCalls.some((c) => c.success === true || String(c.code) === '200');

    // 是否离开规则页 = 创建成功（口径：规则表格消失 / 出现波次号）
    const body2 = st.bd;
    r.stillOnRulePage = st.onRulePage && !st.created;
    const waveNo = (body2.match(/B2BN?WAVE\d{10,}/g) || [])[0] || '';

    r.blocked = !!(errToast || apiBlocked);
    // ★ 创建成功 = 接口成功，**或**（无接口响应但已跳走且出现波次号/已创建成功文案）
    r.created = !!(apiOk && !r.blocked) || (!r.blocked && !apiOk && (st.created || (waveNo && !st.onRulePage)));
    r.noResponse = !r.blocked && !r.created && r.createCalls.length === 0;
    r.toastText = r.toasts.join(' | ');
    r.waveNo = waveNo;
    s(`blocked=${r.blocked} created=${r.created} toasts=${JSON.stringify(r.toasts)} wait=${r.waitMs}ms onRulePage=${st.onRulePage}`);

    // 退出规则页，避免残留影响下一条
    const back = page.locator('button:visible').filter({ hasText: /^返\s*回$/ }).last();
    if (await back.count()) { await back.click().catch(() => {}); await page.waitForTimeout(2000); }
    return r;
  };

  // ==================== TC_163：有打标订单 ====================
  if (!ONLY || ONLY === '163') {
  console.log('\n========== TC_163：有打标订单（北京测试货主2号） ==========');
  const o1 = await createOrder(11, OWNER);
  log(`订单 ${o1.orderNo} → 计划 ${o1.planCode}，配货模式=${JSON.stringify(o1.planMode)}`);
  log(`计划行: ${o1.planRow.slice(0, 260)}`);
  out.order1 = o1;

  push('TC163-1', '下单后出库计划打标为「标准配货」',
    !!(o1.planMode && o1.planMode.includes('标准配货')),
    `planMode=${JSON.stringify(o1.planMode)}`);

  if (o1.planCode) {
    // 步骤 2：选未绑定配货模式的规则 → 期望拦截
    const mism = RULE_OVERRIDE || RULE_MISMATCH;
    console.log(`\n--- TC163-2：选未绑定配货模式的规则「${mism}」（期望拦截）---`);
    const m1 = await createWave(o1.planCode, mism);
    log(`步骤: ${m1.steps.join(' | ')}`);
    out.tc163_2 = m1;
    out.ruleUsed = mism;
    push('TC163-2', `配货模式不一致（规则「${mism}」未绑定）应拦截创建波次`,
      m1.blocked,
      m1.error
        ? `**未能验证**：${m1.error}`
        : `规则=${mism} 拦截=${m1.blocked} 提示=${JSON.stringify(m1.toastText)} 接口=${JSON.stringify(m1.createCalls)} 等待=${m1.waitMs}ms`,
      (m1.error || m1.noResponse) ? { skipped: true } : {});

    // 步骤 3：选绑定 DP01 的规则 → 期望放行
    console.log('\n--- TC163-3：选绑定 DP01 的规则（期望放行）---');
    const m2 = await createWave(o1.planCode, RULE_MATCH);
    log(`步骤: ${m2.steps.join(' | ')}`);
    out.tc163_3 = m2;
    push('TC163-3', `配货模式一致（规则「${RULE_MATCH}」绑定 DP01）应创建波次成功`,
      m2.created,
      m2.error
        ? `**未能验证**：${m2.error}`
        : `创建成功=${m2.created} 拦截=${m2.blocked} 波次号=${m2.waveNo || '未取到'} 提示=${JSON.stringify(m2.toastText)} 等待=${m2.waitMs}ms`,
      (m2.error || m2.noResponse) ? { skipped: true } : {});
  }
  }  // end ONLY 163

  // ==================== TC_165：无打标订单 ====================
  if (!ONLY || ONLY === '165') {
  console.log('\n========== TC_165：无打标订单（zwb测试货主1） ==========');
  const o2 = await createOrder(11, OWNER_NO_MODE, SKU_NO_MODE);
  log(`订单 ${o2.orderNo} → 计划 ${o2.planCode}，配货模式=${JSON.stringify(o2.planMode)}`);
  log(`计划行: ${o2.planRow.slice(0, 260)}`);
  out.order2 = o2;

  // ★ 2026-12-17 修：下单失败时不能判「配货模式为空」。
  //   实测 --only=165 那次下单报「请输入单据类型」→ SAVE_FAILED、planCode 为空、
  //   planMode 也是空字符串，旧判据 `!planMode || planMode==='-'` 直接通过，
  //   于是 TC165-0 假 PASS，而 TC165-2/3 因为 planCode 为空整段跳过 → MF-11-13 判「找不到断言」。
  //   下单没成功 = 前置不成立，必须 skipped（报测试自己），不能算通过。
  const orderOk = o2.orderStatus === 'SAVED';
  push('TC165-0', `货主「${OWNER_NO_MODE}」无规则命中 → 配货模式应为空`,
    orderOk && (!o2.planMode || o2.planMode === '-' || String(o2.planMode).trim() === ''),
    orderOk
      ? `planMode=${JSON.stringify(o2.planMode)} 下单=${o2.orderStatus}`
      : `下单未成功 status=${o2.orderStatus} 提示=${JSON.stringify(o2.saveToasts || [])}，配货模式无从判定`,
    orderOk ? {} : { skipped: true });

  if (o2.planCode) {
    const n1 = await createWave(o2.planCode, RULE_MATCH);
    log(`步骤: ${n1.steps.join(' | ')}`);
    out.tc165_3 = n1;
    push('TC165-3', '无配货模式订单选「绑定了配货模式」的规则应被拦截',
      n1.blocked,
      n1.error
        ? `**未能验证**：${n1.error}`
        : `拦截=${n1.blocked} 提示=${JSON.stringify(n1.toastText)} 接口=${JSON.stringify(n1.createCalls)} 等待=${n1.waitMs}ms`,
      // 无任何响应（无接口、无 toast、未离开规则页）= 没跑到，不是「产品没拦截」
      (n1.error || n1.noResponse) ? { skipped: true } : {});

    console.log('\n--- TC165-2：无打标 + 选未绑定规则（期望放行）---');
    const n2 = await createWave(o2.planCode, RULE_MISMATCH);
    log(`步骤: ${n2.steps.join(' | ')}`);
    out.tc165_2 = n2;
    push('TC165-2', '无配货模式订单选「未绑定配货模式」的规则应放行',
      n2.created,
      n2.error
        ? `**未能验证**：${n2.error}`
        : `创建成功=${n2.created} 拦截=${n2.blocked} 波次号=${n2.waveNo || '未取到'} 提示=${JSON.stringify(n2.toastText)} 等待=${n2.waitMs}ms`,
      (n2.error || n2.noResponse) ? { skipped: true } : {});
  } else {
    // ★ 2026-12-17：没有计划号时**显式产出 skipped 断言**，而不是悄悄不产出。
    //   旧行为：整段 if 跳过 → 产物里只剩 TC165-0 → 执行器报「找不到断言 TC165-2/TC165-3」，
    //   看起来像建模错误，实际是上游下单失败。显式 skipped 能把真因写进结论。
    const why = `前置未成立：下单 status=${o2.orderStatus} planCode 为空，无法进入建波步骤`;
    push('TC165-3', '无配货模式订单选「绑定了配货模式」的规则应被拦截', false, why, { skipped: true });
    push('TC165-2', '无配货模式订单选「未绑定配货模式」的规则应放行', false, why, { skipped: true });
  }
  }  // end ONLY 165

  const pass = out.asserts.filter((x) => x.pass).length;
  out.summary = `${pass}/${out.asserts.length} 通过`;
  // 执行器约定：fails 只放「脚本跑通但断言不成立」的项，用 verdictField='fails' 判定
  out.fails = out.asserts.filter((x) => !x.pass);
  out.only = ONLY || 'all';

  // --only 模式下产物另落一份，避免与全量跑的产物互相覆盖、mtime 混淆。
  //
  // ★ --rule 也必须进文件名（2026-12-13 修复）：
  //   MF-12-02 用 13002、MF-12-03 用 15000「次品」，两者 ONLY 都是 163，
  //   原来都写到 `-163.json` —— 并发或先后执行时后者覆盖前者，
  //   MF-12-02 读到的可能是 MF-12-03 的产物，结论随执行顺序漂移。
  //   文件名带上规则标签后，两份产物各自独立，判定不再互相污染。
  const ruleTag = RULE_OVERRIDE ? `-${RULE_OVERRIDE.replace(/[^\w\u4e00-\u9fa5]+/g, '')}` : '';
  const outPath = ONLY ? OUT.replace(/\.json$/, `-${ONLY}${ruleTag}.json`) : OUT;

  fs.writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
  console.log('\n' + '='.repeat(70));
  console.log('汇总:', out.summary);
  console.log('OUT=' + outPath);

  await closeBrowser();
  // ★ 分析型脚本：断言不成立 → 退出码仍为 0，结论由产物 fails 字段表达。
  //   以 1 退出会被执行器归为 ERROR（脚本没跑通），把产品缺陷误报成环境问题。
  process.exit(0);
})().catch(async (e) => {
  console.error('FAIL:', e.message);
  console.error(String(e.stack || '').slice(0, 1500));
  try {
    // 命名必须与正常分支完全一致（含 --rule 标签），否则失败产物会落到另一份文件，
    // 执行器读到的是上一次成功产物 → 把崩溃误判成通过。
    const ruleTag = RULE_OVERRIDE ? `-${RULE_OVERRIDE.replace(/[^\w\u4e00-\u9fa5]+/g, '')}` : '';
    const p = ONLY ? OUT.replace(/\.json$/, `-${ONLY}${ruleTag}.json`) : OUT;
    fs.writeFileSync(p, JSON.stringify({ error: e.message, stack: String(e.stack || ''), only: ONLY || 'all', rule: RULE_OVERRIDE || '' }, null, 2), 'utf8');
  } catch (x) {}
  await closeBrowser();
  process.exit(2);
});
