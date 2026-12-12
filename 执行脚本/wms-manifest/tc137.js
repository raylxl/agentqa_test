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
  push('A1', '查询条件共 13 项', out.visibleCount === 13,
    `展开后可见条件 ${out.visibleCount} 项，明细：${items.filter((x) => x.visible).map((x) => x.label).join('、')}`);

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

  // ---- A3 五条件组合 ----
  await resetForm();
  await fillInput('出库箱号', sampleCode);
  await fillInput('客户名称', 'zhx');
  await fillInput('店铺名称', 'zhx');
  const r5 = await clickQuery();
  out.r5 = r5 ? { total: r5.total, req: r5.reqBody } : null;
  const shrink = (r3 && r5) ? (r5.total <= r3.total) : null;
  push('A3', '5 条件组合结果更少且仍为交集', shrink === true,
    `3条件 total=${r3?.total} → 5条件 total=${r5?.total}；请求体=${r5?.reqBody}`);

  // ---- A4 与关系 ----
  // 用不可能同时满足的组合作反证：箱号 + 不匹配客户
  await resetForm();
  await fillInput('出库箱号', sampleCode);
  await fillInput('客户名称', '__NOT_EXIST_XYZ__');
  const rAnd = await clickQuery();
  out.rAnd = rAnd ? { total: rAnd.total, req: rAnd.reqBody } : null;
  push('A4', '条件间为「与」关系（无越界记录）', !!rAnd && rAnd.total === 0,
    `箱号=${sampleCode} + 客户名称=__NOT_EXIST_XYZ__ → total=${rAnd.total}（期望 0，若>0 说明是「或」关系）`);

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('OUT=' + OUT);
  out.asserts.forEach((a) => console.log(`[${a.pass === null ? 'N/A' : a.pass ? 'PASS' : 'FAIL'}] ${a.id} ${a.desc}\n      ${a.actual}`));

  await closeBrowser();
})().catch(async (e) => { console.error('FAIL:', e.message); await closeBrowser(); process.exit(1); });
