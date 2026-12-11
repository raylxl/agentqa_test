/**
 * 出库订单 / 出库计划 业务动作
 */
const { gotoMenu } = require('./session');
const ui = require('./ui');

const MENU_ORDER = ['出库', '出库订单'];
const MENU_PLAN = ['出库', '出库计划'];

/** 单号搜索框是 textarea 不是 input，这是改版后的关键差异 */
async function fillOrderSearch(page, orderNo) {
  let box = page.locator('textarea.order-code-search__textarea:visible').first();
  if (!(await box.count())) box = page.locator('textarea[placeholder*="单号"]:visible').first();
  if (!(await box.count())) box = page.locator('input[placeholder*="单号"]:visible, input[placeholder*="订单号"]:visible').first();
  if (!(await box.count())) throw new Error('未找到单号搜索框');
  await box.fill(String(orderNo));
  await page.waitForTimeout(ui.WAIT.tick);
  return box;
}

/**
 * 新建出库订单（支持单 SKU 与多 SKU）
 * @param {object} p {
 *   orderNo,
 *   sku, reqQty,                    // 单 SKU 兼容写法
 *   items: [{sku, qty}, ...],       // 多 SKU 写法（优先）
 *   owner, salesPlatform, docType, carrier, consignee, telephone, address, region, save
 * }
 */
async function createOrder(page, p) {
  const cfg = require('./env').loadConfig();
  // 归一化明细，兼容旧的 sku/reqQty 入参
  const items = (p.items && p.items.length)
    ? p.items.map(it => ({ sku: String(it.sku), qty: String(it.qty) }))
    : [{ sku: String(p.sku), qty: String(p.reqQty) }];
  const out = {
    orderNo: p.orderNo,
    sku: items.length === 1 ? items[0].sku : items.map(i => i.sku).join(','),
    reqQty: items.length === 1 ? items[0].qty : items.map(i => i.qty).join(','),
    items,
    steps: [],
  };
  const log = s => { out.steps.push(s); console.log(s); };

  await gotoMenu(MENU_ORDER);
  await ui.safeClick(page.locator('button:visible').filter({ hasText: /^新\s*增$/ }).first(), page);
  await page.waitForTimeout(ui.WAIT.long);
  log('打开新增页');

  const head = {
    货主: p.owner || cfg.defaultOwner,
    销售平台: p.salesPlatform || cfg.defaultSalesPlatform,
    单据类型: p.docType || cfg.defaultDocType,
    承运公司: p.carrier || cfg.defaultCarrier,
  };
  out.selects = {};
  for (const [label, val] of Object.entries(head)) {
    const r = await ui.pickSelect(page, page, label, val);
    out.selects[label] = r.ok ? r.value : ('FAILED:' + r.reason);
  }
  log('表头下拉: ' + JSON.stringify(out.selects));

  const fill = async (id, val) => {
    const el = page.locator('#' + id).last();
    if (!(await el.count())) return false;
    await el.scrollIntoViewIfNeeded().catch(() => {});
    await el.fill(String(val));
    await page.waitForTimeout(180);
    return true;
  };
  await fill('code', p.orderNo);
  await fill('consignee', p.consignee || cfg.defaultConsignee);
  await fill('telephone', p.telephone || cfg.defaultTelephone);
  await fill('address', p.address || cfg.defaultAddress);

  // 省市区级联
  const region = p.region || cfg.defaultRegion;
  const cascader = page.locator('#linkage').locator('xpath=ancestor::*[contains(@class,"ant-cascader")][1]').first();
  if (await cascader.count()) {
    await cascader.scrollIntoViewIfNeeded().catch(() => {});
    await cascader.click();
    await page.waitForTimeout(ui.WAIT.tick * 2);
    for (const name of region) {
      const opt = page.locator('.ant-cascader-menu-item:visible').filter({ hasText: name }).last();
      if (await opt.count()) {
        await opt.hover().catch(() => {});
        await page.waitForTimeout(220);
        await opt.click().catch(() => {});
        await page.waitForTimeout(380);
      }
    }
    if (await page.locator('.ant-cascader-menus:visible').count()) {
      await page.keyboard.press('Enter').catch(() => {});
      await page.waitForTimeout(ui.WAIT.tick);
    }
    out.region = ((await cascader.innerText().catch(() => '')) || '').replace(/\n/g, ' ');
  }

  // 明细：批量添加弹窗（支持一次勾选多个 SKU）
  await ui.safeClick(page.locator('button:visible:has-text("新增明细")').first(), page);
  await page.waitForTimeout(ui.WAIT.long);
  const modal = page.locator('.ant-modal:visible').last();
  if (!(await modal.count())) throw new Error('批量添加弹窗未出现');

  // 逐个 SKU 查询并勾选（弹窗内查询是覆盖式的，需先记录已勾中的行）
  const picked = new Set();
  for (const it of items) {
    if (picked.has(it.sku)) continue;
    const kw = modal.locator('#keyword');
    await kw.fill('');
    await page.waitForTimeout(200);
    await kw.fill(String(it.sku));
    await page.waitForTimeout(ui.WAIT.tick);
    await modal.locator('button:has-text("查 询"), button:has-text("查询")').first().click();
    await page.waitForTimeout(ui.WAIT.normal);

    const rows = modal.locator('tbody tr');
    const n = await rows.count();
    let target = null;
    for (let i = 0; i < n; i++) {
      if ((((await rows.nth(i).innerText().catch(() => '')) || '')).includes(String(it.sku))) { target = rows.nth(i); break; }
    }
    if (!target) throw new Error('批量添加弹窗内未查到 SKU: ' + it.sku);
    const cb = target.locator('input[type=checkbox]').first();
    if (!(await cb.isChecked().catch(() => false))) {
      await cb.check({ force: true }).catch(async () => {
        await target.locator('.ant-checkbox-wrapper').first().click({ force: true });
      });
    }
    await page.waitForTimeout(ui.WAIT.tick);
    // 回读勾选数，避免静默失败
    const selText = ((await modal.locator('.ant-modal-body').innerText().catch(() => '')) || '')
      .match(/已选\s*(\d+)\s*条/);
    out.steps.push('勾选 ' + it.sku + ' 已选=' + (selText ? selText[1] : '?'));
    picked.add(it.sku);
  }
  await modal.locator('button:has-text("确 定"), button:has-text("确定")').first().click();
  await page.waitForTimeout(ui.WAIT.normal);

  // 确定后明细行是异步渲染：首行可能先是空行，直接读会误判「未找到行」
  // 轮询直到每个 SKU 都出现在明细表里（最多 20s）
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      let allReady = true;
      for (const it of items) {
        const r = page.locator('tbody tr:visible').filter({ hasText: String(it.sku) }).first();
        if (!(await r.count())) { allReady = false; break; }
        const txt = ((await r.innerText().catch(() => '')) || '').replace(/\s+/g, '');
        if (txt.length <= String(it.sku).length + 2) { allReady = false; break; }
      }
      if (allReady) break;
      await page.waitForTimeout(600);
    }
  }
  log('已加入 SKU ' + items.map(i => i.sku).join(','));

  // 明细行：填「请求数量」。发货数量由 SKU 档案带出，只填它不落库。
  // 坑：菜单切换后旧页面的表格仍留在 DOM（display:none），全局 filter 的 .first() 会命中隐藏表，
  // 导致 tbodyTr=0 而误判「未找到行」。必须限定 :visible。
  const dtbl = page.locator('table:visible').filter({ has: page.locator('th', { hasText: '发货数量' }) }).first();
  const hs = await ui.headers(page, dtbl);
  const colIdx = {};
  hs.forEach((h, i) => { if (h) colIdx[h] = i; });
  out.detailHeaders = hs;

  const reqIdx = colIdx['请求数量'];
  if (reqIdx === undefined) throw new Error('明细表未找到「请求数量」列，表头=' + JSON.stringify(hs));

  // 响应式表格里已填值只在 input.value 里，innerText 读不到
  const readCell = async (cell) => {
    const i2 = cell.locator('input').first();
    if (await i2.count()) {
      const v = await i2.inputValue().catch(() => '');
      if (v) return String(v).trim();
    }
    return ((await cell.innerText().catch(() => '')) || '').trim();
  };

  out.filled = [];
  for (const it of items) {
    const drow = dtbl.locator('tbody tr').filter({ hasText: String(it.sku) }).first();
    if (!(await drow.count())) throw new Error('明细表未找到行: ' + it.sku);
    const cell = drow.locator('td').nth(reqIdx);
    await cell.scrollIntoViewIfNeeded().catch(() => {});
    await cell.click();
    await page.waitForTimeout(600);
    let inp = cell.locator('input.ant-input:visible').first();
    if (!(await inp.count())) inp = cell.locator('input:visible').first();
    if (await inp.count()) {
      await inp.click();
      await inp.fill(String(it.qty));
      await page.waitForTimeout(300);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(700);
    }
    let v = await readCell(cell);
    if (v !== String(it.qty)) {
      await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
      await page.waitForTimeout(500);
      v = await readCell(cell);
    }
    out.filled.push({ sku: it.sku, expect: String(it.qty), actual: v });
    log('请求数量 ' + it.sku + '=' + v + (v === String(it.qty) ? '' : ' [不匹配期望 ' + it.qty + ']'));
  }
  out.reqFilled = out.filled.map(f => f.actual).join(',');

  if (p.save !== false) {
    await ui.safeClick(page.locator('button:visible').filter({ hasText: /^保\s*存$/ }).first(), page);
    await page.waitForTimeout(ui.WAIT.slow);
    out.toasts = await ui.readToasts(page);
    const err = out.toasts.some(t => /失败|错误|不能|不足|异常|请/.test(t));
    out.status = err ? 'SAVE_FAILED' : 'SAVED';
    if (err) out.saveError = out.toasts.join(' | ');
    log('保存=' + out.status + (out.saveError ? ' 错误:' + out.saveError : ''));
  } else {
    out.status = 'FILLED_NOT_SAVED';
  }
  return out;
}

/** 出库订单列表查询，返回命中行 + 表头 */
async function queryOrder(page, orderNo, opts = {}) {
  await gotoMenu(opts.menu || MENU_ORDER);
  await fillOrderSearch(page, orderNo);
  await ui.clickQuery(page);
  const hs = await ui.headers(page);
  const rows = await ui.rowTexts(page);
  const hit = rows.filter(r => r.text.includes(String(orderNo)));
  return { url: page.url(), headers: hs, rows, hit: hit.map(r => r.text), found: hit.length > 0 };
}

/** 出库计划查询（含配货模式列） */
async function queryPlan(page, orderNo) {
  await gotoMenu(MENU_PLAN);
  await fillOrderSearch(page, orderNo);
  await ui.clickQuery(page);
  const hs = await ui.headers(page);
  const rows = await ui.rowTexts(page);
  const hit = rows.filter(r => r.text.includes(String(orderNo)));
  const modeIdx = hs.findIndex(h => h === '配货模式' || h.includes('配货模式'));
  let planMode = '';
  if (hit.length && modeIdx >= 0) {
    const row = page.locator('tbody tr:visible').filter({ hasText: String(orderNo) }).first();
    planMode = await ui.cellByHeader(page, row, hs, hs[modeIdx]);
  }
  return {
    url: page.url(), headers: hs, rows, hit: hit.map(r => r.text),
    found: hit.length > 0, planMode,
    statusText: hit.length ? extractStatus(hit[0].text, hs) : '',
  };
}

/** 从行文本里粗取状态关键字 */
function extractStatus(rowText, headList) {
  const m = String(rowText || '').match(
    /(待复核|已复核|待拣货|待领取|已出库|已取消|待分配|未分配|已分配|待计划|待处理|处理中|已完成|待释放|异常|作废)/
  );
  return m ? m[1] : '';
}

module.exports = { createOrder, queryOrder, queryPlan, fillOrderSearch, MENU_ORDER, MENU_PLAN };
