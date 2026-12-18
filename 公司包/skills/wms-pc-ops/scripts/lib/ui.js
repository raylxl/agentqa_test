/**
 * 页面交互原子操作。这些是把历史脚本里反复踩坑后的写法固化下来，
 * 修改前先读 references/03-页面定位与坑位.md 的对应条目。
 */

const WAIT = { tick: 350, short: 900, normal: 1800, long: 2800, slow: 3600 };

/** 读取当前可见的消息提示（toast / 表单错误 / 通知） */
async function readToasts(page) {
  return page.evaluate(() => {
    const sel = [
      '.ant-message-notice-content',
      '.ant-message-custom-content',
      '.ant-notification-notice-message',
      '.ant-notification-notice-description',
      '.ant-form-item-explain-error',
    ].join(',');
    return [...document.querySelectorAll(sel)]
      .map(e => (e.innerText || '').trim()).filter(Boolean);
  }).catch(() => []);
}

/**
 * 全页扫描关键文案。
 * 有些提示不是 toast（渲染在页面内、body 底部），只监听 toast 容器会漏抓。
 */
async function pageHasText(page, pattern) {
  const body = await page.locator('body').innerText().catch(() => '');
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
  return { hit: re.test(body), tail: body.replace(/\s+/g, ' ').slice(-600) };
}

/** 表头文本数组（去空白），用于按列名建索引，不要用 nth-child */
async function headers(page, table) {
  const t = table || page.locator('table:visible').first();
  const list = await t.locator('thead th').allTextContents().catch(() => []);
  return list.map(s => String(s || '').replace(/\s+/g, ''));
}

/** 依据表头名取单元格文本；idx 与实际 td 有 checkbox 空列错位时自动校正 */
async function cellByHeader(page, row, headList, name, ctx) {
  const i = headList.findIndex(h => h === name || (ctx && h.includes(name)));
  if (i < 0) return '';
  const tds = row.locator('td');
  const n = await tds.count();
  // 表头常以空字符串占位 checkbox 列，列数与 td 数可能一致；不一致时按尾部对齐
  const cands = [i, i + 1, i - 1].filter(x => x >= 0 && x < n);
  for (const c of cands) {
    const v = ((await tds.nth(c).innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (v) return v;
  }
  return '';
}

/** 表格全量行文本 */
async function rowTexts(page, opts = {}) {
  const rows = page.locator(opts.scope ? `${opts.scope} tbody tr:visible` : 'tbody tr:visible');
  const n = await rows.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = ((await rows.nth(i).innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (t && !/暂无数据/.test(t)) out.push({ i, text: t });
  }
  return out;
}

/** 点查询按钮；找不到就用输入框回车兜底 */
async function clickQuery(page) {
  const btn = page.locator('button:visible')
    .filter({ hasText: /^查\s*询$|^搜\s*索$|^查\s*找$/ }).first();
  if (await btn.count()) {
    await btn.click();
  } else {
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(WAIT.long);
}

/** 在指定 form-item 内选择 antd 下拉值（支持输入过滤 + 精确匹配） */
async function pickSelect(page, scope, labelText, optionText, opts = {}) {
  const item = scope.locator('.ant-form-item').filter({ hasText: labelText }).last();
  const sel = item.locator('.ant-select').first();
  if (!(await sel.count())) return { ok: false, reason: 'form-item 内无 select: ' + labelText };
  await sel.scrollIntoViewIfNeeded().catch(() => {});
  const input = sel.locator('input').first();
  if (await input.isDisabled().catch(() => false)) return { ok: false, reason: 'disabled' };

  await sel.locator('.ant-select-selector').first().click({ force: true });
  await page.waitForTimeout(WAIT.short);
  if (optionText) {
    const dd = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option');

    // ★ 2026-12-17 修：先等下拉真的渲染出选项，再判「找不到」。
    //   原实现点开就立刻读，若选项是异步加载的（如「销售平台」走接口取平台列表），
    //   会读到 0 项 → 报「未找到选项: 淘宝」，而上一次运行同样的代码却成功。
    //   实测 tc163 --only=165 因此下单 SAVE_FAILED（提示「请输入销售平台」），
    //   把一条用例的失败原因伪装成业务问题。等不到再报错，并在错误里带上实际选项便于定位。
    let waited = 0;
    while ((await dd.count()) === 0 && waited < 6000) {
      await page.waitForTimeout(300);
      waited += 300;
    }

    if (await input.count()) { await input.fill(String(optionText)).catch(() => {}); await page.waitForTimeout(WAIT.tick * 2); }
    // 过滤后可能仍在渲染，再等一小会
    if ((await dd.count()) === 0) await page.waitForTimeout(WAIT.short);

    let opt = dd.filter({ hasText: String(optionText) }).first();
    if (opts.exact !== false) {
      const all = await dd.evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()));
      const k = all.findIndex(t => t === String(optionText));
      if (k >= 0) opt = dd.nth(k);
    }
    if (!(await opt.count())) {
      const all = await dd.evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim())).catch(() => []);
      await page.keyboard.press('Escape');
      return { ok: false, reason: `未找到选项: ${optionText}（下拉实际 ${all.length} 项：${all.slice(0, 8).join('/')}）`, options: all };
    }
    await opt.click();
    await page.waitForTimeout(WAIT.short);
  }
  const val = await sel.locator('.ant-select-selection-item').first().innerText().catch(() => '');
  return { ok: true, value: (val || '').trim() };
}

/** 展开下拉，读出全部选项（用于枚举/字段范围核对） */
async function readSelectOptions(page, scope, labelText) {
  const item = scope.locator('.ant-form-item').filter({ hasText: labelText }).last();
  const sel = item.locator('.ant-select').first();
  if (!(await sel.count())) return [];
  await sel.locator('.ant-select-selector').first().click({ force: true });
  await page.waitForTimeout(WAIT.short);
  const opts = await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
    .evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return opts;
}

/** 勾选表格行（按内容匹配） */
async function checkRow(page, keyword, opts = {}) {
  const row = page.locator(opts.scope ? `${opts.scope} tbody tr:visible` : 'tbody tr:visible')
    .filter({ hasText: keyword }).first();
  if (!(await row.count())) throw new Error('未找到行: ' + keyword);
  const cb = row.locator('.ant-checkbox-input, input[type=checkbox]').first();
  if (await cb.count()) {
    await cb.check({ force: true }).catch(async () => {
      await row.locator('.ant-checkbox-wrapper').first().click({ force: true });
    });
  } else {
    await row.click({ position: { x: 18, y: 18 } });
  }
  await page.waitForTimeout(WAIT.tick * 2);
  const checked = await row.locator('.ant-checkbox-checked').count().catch(() => 0);
  return { row, checked: checked > 0 };
}

/** 点确认弹窗（antd modal / confirm / popconfirm） */
async function confirmDialog(page) {
  const ok = page.locator(
    '.ant-modal:visible button:has-text("确 定"), .ant-modal:visible button:has-text("确定"),'
    + '.ant-modal-confirm:visible button:has-text("确 定"), .ant-modal-confirm:visible button:has-text("确定"),'
    + '.ant-popover:visible button:has-text("确 定"), .ant-popconfirm:visible button:has-text("确 定")'
  ).last();
  if (await ok.count()) {
    const text = ((await page.locator('.ant-modal:visible, .ant-modal-confirm:visible').last().innerText().catch(() => '')) || '').slice(0, 400);
    await ok.click();
    await page.waitForTimeout(WAIT.long);
    return { clicked: true, text };
  }
  return { clicked: false };
}

/** 点保存/提交类按钮。按钮 disabled 时不报错，作为「保存被禁止」的有效信号返回 */
async function clickSave(page, scope) {
  const q = scope || page;
  const btn = q.locator('button:visible').filter({ hasText: /^保\s*存$|^提\s*交$|^确\s*定$/ }).last();
  if (!(await btn.count())) return { clicked: false, reason: 'NO_SAVE_BTN' };
  const disabled = await btn.isDisabled().catch(() => false);
  if (disabled) {
    return {
      clicked: false, disabled: true, reason: 'SAVE_BTN_DISABLED',
      toasts: await readToasts(page),
    };
  }
  await btn.click();
  await page.waitForTimeout(WAIT.long);
  return { clicked: true, disabled: false, toasts: await readToasts(page) };
}

/** 页面当前是否还有打开的弹窗/抽屉（判断保存是否被拦截的通用信号） */
async function overlayOpen(page) {
  return (await page.locator('.ant-modal:visible, .ant-drawer:visible').count().catch(() => 0)) > 0;
}

/** 截图（自动落到 shots 目录） */
async function shot(page, name, cfg) {
  const fs = require('fs');
  const path = require('path');
  const dir = (cfg && cfg.shotsDir) || require('./env').loadConfig().shotsDir;
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name.replace(/[\\/:*?"<>|]/g, '_') + '.png');
  await page.screenshot({ path: p, fullPage: true }).catch(() => {});
  return p;
}

/** 安全点击：先滚动进视野，被遮挡时 force */
async function safeClick(locator, page) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  try {
    await locator.click({ timeout: 6000 });
  } catch (e) {
    await locator.click({ force: true });
  }
  if (page) await page.waitForTimeout(WAIT.short);
}

function escapeReSafe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

module.exports = {
  WAIT, readToasts, pageHasText, headers, cellByHeader, rowTexts, clickQuery,
  pickSelect, readSelectOptions, checkRow, confirmDialog, clickSave, overlayOpen,
  shot, safeClick, escapeReSafe,
};
