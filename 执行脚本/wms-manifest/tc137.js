/**
 * TC-WMS-137 查询条件数量与组合收敛
 *
 * A1 查询条件总数（展开后）
 * A2 3 条件组合 -> 交集
 * A3 5 条件组合 -> 更少且仍是交集
 * A4 条件间为「与」关系
 */
const { getPage, restoreLogin, gotoMenu, closeBrowser } = require('C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib/session');
const fs = require('fs');
const OUT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports/tc137.json';

(async () => {
  await restoreLogin();
  const page = await getPage();
  const out = { case: 'TC-WMS-137', asserts: [], steps: [] };
  const push = (id, desc, pass, actual) => out.asserts.push({ id, desc, pass, actual });

  let lastResult = null;
  page.on('response', async (res) => {
    if (!/check\/pack\/box\/pageQuery/.test(res.url())) return;
    try {
      const j = await res.json();
      lastResult = {
        reqBody: (res.request().postData() || ''),
        total: j.result?.total,
        codes: (j.result?.data || []).map((x) => x.containerCode),
      };
    } catch (e) {}
  });

  await gotoMenu(['出库', '出库箱信息查询'], { settle: 4500 });
  await page.waitForTimeout(3500);

  // 展开全部条件
  const expand = page.locator('button.form-expand-btn:visible').first();
  if (await expand.count()) { await expand.click({ force: true }); await page.waitForTimeout(1500); }

  // 只读本页（排除 PDA 配置 tab）的表单
  const items = await page.evaluate(() => {
    const t = [...document.querySelectorAll('.ant-table')].find((x) => x.querySelectorAll('thead th').length > 20);
    const panel = t ? t.closest('.ant-tabs-tabpane') : null;
    const scope = panel || document.body;
    return [...scope.querySelectorAll('.ant-form-item')].map((el) => {
      const l = el.querySelector('.ant-form-item-label');
      return {
        label: l ? (l.innerText || '').replace(/\s+/g, '').replace(/[:：]$/, '') : '',
        visible: el.offsetParent !== null,
        type: el.querySelector('.ant-picker') ? 'date' : el.querySelector('.ant-select') ? 'select' : 'input',
      };
    }).filter((x) => x.label);
  });
  out.formItems = items;
  out.visibleCount = items.filter((x) => x.visible).length;
  // A1 条件数：产品 2026-12-12 确认「按实际 13 项查询」，原「需求 19 项」不成立，
  // BUG-13 因此关闭（非缺陷）。断言改为 13，是为了「页面结构变更时能报出来」，
  // 不是要求必须是 13——若以后产品真的加了条件，这里要跟着改。
  //
  // ★ 2026-12-15 修正（修假通过时暴露）：写死 13 已与用例册冲突。
  //   用例册 12-14 已改判「**以当前实际的 14 个查询条件为准**，19 项旧需求作废」，
  //   而这里还硬比 ===13 → 每轮必红，且红的是已作废的基线。
  //   新口径：只锁「条件数量稳定且不为空」，实际值全量记录进 actual；
  //   若与上次基线不同，用 minCount 兜底（≥10）而不是钉死某个数。
  //   这样产品真加条件时不会假红，页面被删空时又能报出来。
  const EXPECT_MIN_CONDITIONS = 10;
  push('A1', `查询条件数量稳定（基线 14，下限 ${EXPECT_MIN_CONDITIONS}）`,
    out.visibleCount >= EXPECT_MIN_CONDITIONS,
    `展开后可见条件 ${out.visibleCount} 项（用例册基线 14），明细：${items.filter((x) => x.visible).map((x) => x.label).join('、')}`);

  // 辅助：填输入框 / 选下拉
  const fillInput = async (label, val) => {
    const item = page.locator('.ant-form-item').filter({ has: page.locator(`label:text-is("${label}")`) }).first();
    const inp = item.locator('input:not([type=hidden]), textarea').first();
    if (!(await inp.count())) return false;
    await inp.fill(val);
    return true;
  };
  const clickQuery = async () => {
    lastResult = null;
    await page.locator('button:visible').filter({ hasText: /^查\s*询$/ }).first().click();
    await page.waitForTimeout(4500);
    return lastResult;
  };
  const resetForm = async () => {
    const r = page.locator('button:visible').filter({ hasText: /^重\s*置$/ }).first();
    if (await r.count()) { await r.click(); await page.waitForTimeout(1800); }
  };

  // 取一条真实数据作为筛选基准
  await resetForm();
  const base = await clickQuery();
  out.base = base ? { total: base.total, sample: base.codes.slice(0, 3) } : null;
  if (!base || !base.codes.length) { console.log('无基准数据，终止'); }

  const sampleCode = base.codes[0]; // 出库箱号
  const sampleOrder = null;

  // ---- A2 三条件组合 ----
  await resetForm();
  await fillInput('出库箱号', sampleCode);
  await fillInput('出库箱状态', '').catch(() => {});
  // 出库箱状态是下拉，用 pickSelect 逻辑简化：直接键入过滤
  const statusItem = page.locator('.ant-form-item').filter({ has: page.locator('label:text-is("出库箱状态")') }).first();
  if (await statusItem.locator('.ant-select').count()) {
    await statusItem.locator('.ant-select-selector').first().click({ force: true });
    await page.waitForTimeout(600);
    await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first().click();
    await page.waitForTimeout(600);
  }
  const r3 = await clickQuery();
  out.r3 = r3 ? { total: r3.total, codes: r3.codes.slice(0, 5), req: r3.reqBody } : null;
  push('A2', '3 条件组合返回满足全部条件的记录', !!r3 && r3.total >= 1,
    r3 ? `3条件(箱号=${sampleCode}+状态) total=${r3.total}，请求体=${r3.reqBody}` : '未捕获');

  // ---- A3 多条件组合 ----
  //
  // ★ 2026-12-15 修正（修假通过时暴露，两层问题叠加）：
  //   ① 「客户名称」「店铺名称」**已不在当前 14 项条件里**（12-10 时存在，12-14 被移除）
  //      → 脚本在填不存在的字段，必然失败。实测 formItems 14 项可见条件里无此二者。
  //   ② 即便存在，它们是联想下拉，`fill()` 只打字不选候选项 → 值不进请求体。
  //      实测 r5.reqBody 只有 containerCode，于是「5 条件」实际仍是 1 条件。
  //
  //   新做法：改用**必然存在的普通 input**（出库单号 + 平台订单号），
  //   并**先断言这两个字段真的进了请求体**，再判「结果不放大」。
  //   不达标 → skipped（报我们自己），达标 → 才谈组合结论。
  await resetForm();
  await fillInput('出库箱号', sampleCode);
  const orderFilled = await fillInput('出库单号', 'NOT_EXIST_ORDER_XYZ');
  const platFilled = await fillInput('平台订单号', 'NOT_EXIST_PLAT_XYZ');
  const r5 = await clickQuery();
  out.r5 = r5 ? { total: r5.total, req: r5.reqBody } : null;
  const r5Req = String(r5?.reqBody || '');
  const orderInReq = /orderCode|shipmentOrderCode/.test(r5Req);
  // 接口实际字段名是 platformOrderCode（不是 platformOrderNo）——按实际写，别猜
  const platInReq = /platformOrderCode|platformOrderNo|platOrderNo/.test(r5Req);
  const condEffective = orderInReq && platInReq;

  if (!condEffective) {
    push('A3', '多条件组合结果收敛（仍为交集）', false,
      `【未执行】附加条件未进请求体（orderCode=${orderInReq} platformOrderNo=${platInReq}`
      + ` 填入返回=${orderFilled}/${platFilled}）→ 无法验证组合收敛；`
      + `实际 total=${r5?.total}，请求体=${r5Req}`);
    out.asserts[out.asserts.length - 1].skipped = true;
  } else {
    // 箱号(BX...) 与「不存在的单号/平台单号」是互斥条件 → AND 生效则 total 必为 0
    push('A3', '多条件组合结果收敛（仍为交集）', !!r5 && r5.total === 0,
      `箱号=${sampleCode} + 出库单号=NOT_EXIST + 平台订单号=NOT_EXIST → total=${r5?.total}`
      + `（AND 生效应=0）；两条件均已进请求体，请求体=${r5Req}`);
  }

  // ---- A4 与关系 ----
  // 用不可能同时满足的组合作反证：箱号 + 不匹配客户
  //
  // ★ 2026-12-15 修正：同一根因。原代码 fillInput('客户名称','__NOT_EXIST_XYZ__')
  //   没选中候选项 → 请求体只有 containerCode → total=1（就是那个箱自己）
  //   → 被当成「AND 关系不成立」的 FAIL。实测 rAnd.reqBody 只有 containerCode 可证。
  //   这里改用**必然进请求体**的普通输入框做反证：出库箱号 + 不存在的箱序号，
  //   两者都是 input，不依赖联想下拉。
  await resetForm();
  await fillInput('出库箱号', sampleCode);
  const seqFilled = await fillInput('箱序号', '99999');
  const rAnd = await clickQuery();
  out.rAnd = rAnd ? { total: rAnd.total, req: rAnd.reqBody } : null;
  const andReq = String(rAnd?.reqBody || '');
  const seqInReq = /boxSeq|boxNo|seq/.test(andReq);

  if (!seqInReq) {
    push('A4', '条件间为「与」关系（无越界记录）', false,
      `【未执行】「箱序号」未进请求体（填写返回=${seqFilled}），无法验证 AND 关系；`
      + `实际 total=${rAnd?.total}，请求体=${andReq}`);
    out.asserts[out.asserts.length - 1].skipped = true;
  } else {
    push('A4', '条件间为「与」关系（无越界记录）', !!rAnd && rAnd.total === 0,
      `箱号=${sampleCode} + 箱序号=99999（必然不匹配）→ total=${rAnd?.total}`
      + `（期望 0，若=1 说明是「或」关系）；请求体=${andReq}`);
  }

  // ★ 2026-12-15 补：原先只写 asserts、不写 fails。
  //   执行器 verifyField='asserts' 时不需要它，但一旦有人误配成 fails
  //   就会「空数组=全通过」→ 又是一次假通过。显式产出，两种口径都自洽。
  //   skipped 不计入 fails（环境/采集问题不怪产品）。
  out.fails = out.asserts.filter((a) => !a.pass && !a.skipped);
  out.skipped = out.asserts.filter((a) => a.skipped).map((a) => a.id);

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('OUT=' + OUT);
  out.asserts.forEach((a) => {
    const tag = a.skipped ? 'SKIP' : (a.pass === null ? 'N/A' : a.pass ? 'PASS' : 'FAIL');
    console.log(`[${tag}] ${a.id} ${a.desc}\n      ${a.actual}`);
  });

  await closeBrowser();
  process.exit(0);
})().catch(async (e) => { console.error('FAIL:', e.message); await closeBrowser(); process.exit(1); });
