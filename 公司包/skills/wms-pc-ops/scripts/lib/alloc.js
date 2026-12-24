/**
 * 配货模式（配置 → 配货模式）业务动作：查询 / 新增 / 编辑 / 启停 / 引用保护判定
 *
 * 页面事实：
 * - 列表列：空(checkbox) / 序号 / 配货模式编码 / 配货模式名称 / 描述 / 优先级 / 状态 / 更新时间 / 更新人 / 操作
 * - 新增是弹窗，字段 id：modeCode / modeName / priority / remark，另有 订单强制制货、是否有效、复核模式
 * - 列表行「禁用/启用」是操作按钮文字，不是状态；状态要按「状态」列精确取
 */
const { gotoMenu } = require('./session');
const ui = require('./ui');

const MENU = ['配置', '配货模式'];
const LIST_COLS = { code: '配货模式编码', name: '配货模式名称', priority: '优先级', state: '状态', updatedAt: '更新时间' };

async function openList(page) {
  await gotoMenu(MENU);
  await page.waitForTimeout(1200);
  return page.url();
}

/** 按条件查询列表 */
async function query(page, q = {}) {
  await openList(page);
  // 列表首屏会二次渲染，早填的值可能被冲掉；填完做一次回读校验
  const setField = async (id, val) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const e = page.locator('#' + id).first();
      if (!(await e.count())) return false;
      await e.scrollIntoViewIfNeeded().catch(() => {});
      await e.fill(String(val));
      await page.waitForTimeout(300);
      const got = await e.inputValue().catch(() => '');
      if (String(got) === String(val)) return true;
      await page.waitForTimeout(700);
    }
    return false;
  };
  if (q.code) await setField('modeCode', q.code);
  if (q.name) await setField('modeName', q.name);
  if (q.remark) await setField('remark', q.remark);
  if (q.priority) await setField('priority', q.priority);
  await ui.clickQuery(page);

  const hs = await ui.headers(page);
  const rows = await ui.rowTexts(page);
  return { headers: hs, rows, count: rows.length, empty: rows.length === 0 };
}

/** 取某编码行，并把各列拆出来（状态按列名精确取，避免把「禁用」按钮当状态） */
async function findRow(page, code) {
  const hs = await ui.headers(page);
  const row = page.locator('tbody tr:visible').filter({ hasText: String(code) }).first();
  if (!(await row.count())) return null;
  const cells = {};
  const tds = row.locator('td');
  const n = await tds.count();
  for (let i = 0; i < n; i++) {
    const h = hs[i] || ('col' + i);
    cells[h] = ((await tds.nth(i).innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  }
  const stateIdx = hs.findIndex(h => h === LIST_COLS.state);
  return {
    row, cells, headers: hs,
    state: stateIdx >= 0 ? cells[hs[stateIdx]] : '',
    text: ((await row.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim(),
  };
}

/** 新增配货模式 */
async function add(page, p) {
  const out = { input: p, steps: [] };
  const log = s => { out.steps.push(s); console.log(s); };
  await openList(page);
  await ui.safeClick(page.locator('button:visible').filter({ hasText: /^新\s*增$/ }).first(), page);
  await page.waitForTimeout(ui.WAIT.long);
  const modal = page.locator('.ant-modal:visible').last();
  if (!(await modal.count())) throw new Error('新增弹窗未出现');
  out.formTitle = ((await modal.locator('.ant-modal-title').innerText().catch(() => '')) || '').trim();

  const set = async (id, v) => {
    const el = modal.locator('#' + id).first();
    if (await el.count()) { await el.fill(String(v)); await page.waitForTimeout(160); return true; }
    return false;
  };
  if (p.code !== undefined) await set('modeCode', p.code);
  if (p.name !== undefined) await set('modeName', p.name);
  if (p.priority !== undefined) await set('priority', p.priority);
  if (p.remark !== undefined) await set('remark', p.remark);
  if (p.reviewMode) out.reviewMode = await ui.pickSelect(page, modal, '复核模式', p.reviewMode, { exact: p.exact !== false });
  if (p.valid !== undefined) {
    const sw = modal.locator('.ant-switch').first();
    if (await sw.count()) {
      const on = (await sw.getAttribute('aria-checked')) === 'true';
      if (on !== !!p.valid) await sw.click();
    }
  }
  if (Array.isArray(p.sql) && p.sql.length) out.sql = await addSqlRules(page, modal, p.sql);

  // 记录弹窗结构，便于排查字段改版
  out.formFields = await modal.locator('.ant-form-item label').allTextContents().catch(() => []);
  out.inputValues = {
    modeCode: await modal.locator('#modeCode').inputValue().catch(() => ''),
    modeName: await modal.locator('#modeName').inputValue().catch(() => ''),
    priority: await modal.locator('#priority').inputValue().catch(() => ''),
    remark: await modal.locator('#remark').inputValue().catch(() => ''),
  };

  out.save = await ui.clickSave(page, modal);
  out.overlayStillOpen = await ui.overlayOpen(page);
  out.status = out.save.clicked && !out.overlayStillOpen ? 'SAVED' : (out.overlayStillOpen ? 'BLOCKED' : 'NO_SAVE_BTN');
  log('新增结果=' + out.status + ' 提示=' + JSON.stringify(out.save.toasts || []));
  return out;
}

/** 给弹窗内 SQL 规则加条件 */
async function addSqlRules(page, modal, rules) {
  const results = [];
  for (const r of rules) {
    await modal.locator('button:visible:has-text("添加条件")').first().click();
    await page.waitForTimeout(ui.WAIT.normal);
    const sels = modal.locator('.ant-select');
    const n = await sels.count();
    const textOf = async i => ((await sels.nth(i).innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

    // 字段
    for (let i = 0; i < n; i++) {
      if ((await textOf(i)).includes('选择字段')) {
        await sels.nth(i).locator('.ant-select-selector').first().click({ force: true });
        await page.waitForTimeout(ui.WAIT.short);
        const opt = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
          .filter({ hasText: r.field }).first();
        if (await opt.count()) await opt.click();
        await page.waitForTimeout(ui.WAIT.short);
        results.push({ step: 'field', value: r.field });
        break;
      }
    }
    // 操作符
    for (let i = 0; i < n; i++) {
      if ((await textOf(i)).includes('选择操作符')) {
        await sels.nth(i).locator('.ant-select-selector').first().click({ force: true });
        await page.waitForTimeout(ui.WAIT.short);
        const dd = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option');
        let opt = dd.filter({ hasText: new RegExp('^\\s*' + ui.escapeReSafe(r.op) + '\\s*$') }).first();
        if (!(await opt.count())) opt = dd.filter({ hasText: r.op }).first();
        if (await opt.count()) await opt.click();
        await page.waitForTimeout(ui.WAIT.short);
        results.push({ step: 'op', value: r.op });
        break;
      }
    }
    // 值（可搜索 select）
    let valSel = null;
    for (let i = 0; i < n; i++) {
      if ((await textOf(i)).includes('输入可搜索')) { valSel = sels.nth(i); break; }
    }
    if (valSel && r.value !== undefined && r.value !== '') {
      await valSel.locator('.ant-select-selector').first().click({ force: true });
      await page.waitForTimeout(ui.WAIT.short);
      const si = valSel.locator('input').first();
      await si.fill(String(r.value)).catch(() => {});
      await page.waitForTimeout(1200);
      const opt = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
        .filter({ hasText: String(r.value) }).first();
      if (await opt.count()) await opt.click();
      await page.waitForTimeout(ui.WAIT.short);
      results.push({ step: 'value', value: r.value });
    }
  }
  return results;
}

/** 打开编辑弹窗（不改任何值），用于核对带出值 / 只读性 / 按钮可用性 */
async function openEdit(page, code) {
  await openList(page);
  if (code) { const e = page.locator('#modeCode').first(); if (await e.count()) await e.fill(String(code)); }
  await ui.clickQuery(page);
  const hit = await findRow(page, code);
  if (!hit) return { found: false };

  const btns = await hit.row.locator('a:visible, span:visible, button:visible')
    .evaluateAll(els => els.map(e => ({
      text: (e.innerText || '').replace(/\s+/g, ' ').trim(),
      cls: e.className || '',
      ariaDisabled: e.getAttribute('aria-disabled'),
      pointerEvents: getComputedStyle(e).pointerEvents,
      cursor: getComputedStyle(e).cursor,
      color: getComputedStyle(e).color,
      opacity: getComputedStyle(e).opacity,
    })).filter(x => x.text));
  const editBtn = hit.row.locator('a:visible, span:visible, button:visible').filter({ hasText: /^编\s*辑$/ }).last();
  const res = { found: true, rowText: hit.text, state: hit.state, buttons: btns, editBtnCount: await editBtn.count() };
  res.editBtnDisabledAttr = await editBtn.getAttribute('aria-disabled').catch(() => null);
  res.editBtnDisabledProp = await editBtn.isDisabled().catch(() => false);
  res.editBtnTooltip = await hasTooltip(page, editBtn);
  if (!(await editBtn.count())) return res;
  await editBtn.click();
  await page.waitForTimeout(ui.WAIT.normal);
  const modal = page.locator('.ant-modal:visible').last();
  res.modalOpened = (await modal.count()) > 0;
  if (res.modalOpened) {
    res.values = {
      modeCode: await modal.locator('#modeCode').inputValue().catch(() => ''),
      modeName: await modal.locator('#modeName').inputValue().catch(() => ''),
      priority: await modal.locator('#priority').inputValue().catch(() => ''),
      remark: await modal.locator('#remark').inputValue().catch(() => ''),
    };
    res.codeReadonly = await modal.locator('#modeCode').evaluate(el => el.disabled || el.className.includes('disabled')).catch(() => false);
    res.sqlPreview = await modal.locator('body').innerText().then(t => (t.match(/[^\n]*=[^\n]*|[^\n]*!=[^\n]*/g) || []).slice(0, 6)).catch(() => []);
  }
  return res;
}

/** hover 判定是否存在 tooltip / title 提示 */
async function hasTooltip(page, locator) {
  const before = await page.locator('.ant-tooltip:visible').count().catch(() => 0);
  const titleAttr = await locator.getAttribute('title').catch(() => null);
  await locator.hover({ force: true }).catch(() => {});
  await page.waitForTimeout(1200);
  const tips = await page.locator('.ant-tooltip:visible .ant-tooltip-inner').allInnerTexts().catch(() => []);
  const after = await page.locator('.ant-tooltip:visible').count().catch(() => 0);
  return { title: titleAttr, tips: tips.map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean), appeared: after > before, count: after };
}

/** 保存编辑（用于验证被引用配置的保存拦截） */
async function saveEdit(page, code, patch) {
  const out = { code, patch, steps: [] };
  await openList(page);
  const e = page.locator('#modeCode').first();
  if (await e.count()) await e.fill(String(code));
  await ui.clickQuery(page);
  const hit = await findRow(page, code);
  if (!hit) throw new Error('未查到配货模式: ' + code);
  const editBtn = hit.row.locator('a:visible, span:visible, button:visible').filter({ hasText: /^编\s*辑$/ }).last();
  if (!(await editBtn.count())) throw new Error('未找到编辑按钮');
  await editBtn.click();
  await page.waitForTimeout(ui.WAIT.normal);
  const modal = page.locator('.ant-modal:visible').last();
  if (!(await modal.count())) { out.status = 'NO_MODAL'; return out; }

  out.before = { remark: await modal.locator('#remark').inputValue().catch(() => '') };
  for (const [id, v] of Object.entries(patch || {})) {
    const el = modal.locator('#' + id).first();
    if (await el.count()) await el.fill(String(v));
  }
  out.save = await ui.clickSave(page, modal);
  out.overlayStillOpen = await ui.overlayOpen(page);
  // disabled 保存按钮 = 已生效的拦截（比点后报错更早更明确）
  out.saveDisabled = !!(out.save && out.save.disabled);
  out.status = out.saveDisabled ? 'BLOCKED_DISABLED'
    : (out.overlayStillOpen ? 'BLOCKED' : (out.save && out.save.clicked ? 'SAVED' : 'NO_SAVE_BTN'));
  out.bodyHit = await ui.pageHasText(page, /使用中|不支持更新|不能禁用|被引用/);
  // 被拦截时撤销未生效改动
  if (out.status !== 'SAVED') {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
  }
  return out;
}

/** 启用 / 停用 */
async function toggleState(page, code, target) {
  const want = target === 'disable' ? '停用' : '启用';
  const out = { code, target, want };
  await openList(page);
  const e = page.locator('#modeCode').first();
  if (await e.count()) await e.fill(String(code));
  await ui.clickQuery(page);
  const hit = await findRow(page, code);
  if (!hit) throw new Error('未查到配货模式: ' + code);
  out.stateBefore = hit.state;
  out.rowText = hit.text;

  if (hit.state === want) {
    out.skipped = true;
    out.stateAfter = hit.state;
    out.status = 'ALREADY';
    return out;
  }

  const btnRx = target === 'disable' ? /^禁\s*用$/ : /^启\s*用$/;
  const btn = hit.row.locator('a:visible, span:visible, button:visible').filter({ hasText: btnRx }).last();
  if (!(await btn.count())) throw new Error(`行内未找到「${target === 'disable' ? '禁用' : '启用'}」按钮`);
  out.btnTooltip = await hasTooltip(page, btn);
  await btn.click();
  await page.waitForTimeout(ui.WAIT.normal);
  out.confirm = await ui.confirmDialog(page);
  out.toasts = await ui.readToasts(page);
  // 提示也可能是渲染在页面内的文案，不只在 toast 容器
  out.bodyHit = await ui.pageHasText(page, /不能禁用|正在使用中|使用中/);

  await openList(page);
  const e2 = page.locator('#modeCode').first();
  if (await e2.count()) await e2.fill(String(code));
  await ui.clickQuery(page);
  const hit2 = await findRow(page, code);
  out.stateAfter = hit2 ? hit2.state : '';
  out.status = out.stateAfter === want ? 'OK' : 'MISMATCH';

  // ★ 2026-12-18：MISMATCH 要能说清是「我这边没点到确认」还是「产品真的没生效」。
  //   之前一律归成同一句，导致「确认框没点掉」被当成产品缺陷排查了很久。
  if (out.status === 'MISMATCH') {
    out.diag = out.confirm && out.confirm.clicked
      ? `已点确认（弹窗文案：${String(out.confirm.text || '').replace(/\s+/g, ' ').slice(0, 80)}），但状态仍为「${out.stateAfter}」→ 产品侧未生效`
      : '未出现二次确认弹窗（或出现后未点到）→ 本次操作可能未真正提交，状态未变不代表产品问题';
  }
  return out;
}

module.exports = { query, findRow, add, openEdit, saveEdit, toggleState, openList, hasTooltip, addSqlRules, MENU, LIST_COLS };
