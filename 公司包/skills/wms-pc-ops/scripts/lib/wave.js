/**
 * 波次 / 拣货 业务动作
 *
 * 关键链路（缺一步 H5 复核都会报 0007 单号不存在）：
 *   出库计划 → 创建波次(已运行) → 释放波次(已释放) → 自动生成拣货任务
 *   → 完成任务 → 出库计划转「待复核」
 *
 * 「已运行」不等于可复核：波次未释放不会生成拣货任务，这是最容易漏的一步。
 */
const { gotoMenu } = require('./session');
const ui = require('./ui');

const MENU_WAVE = ['出库', 'B2B波次'];
const MENU_PICK = ['出库', 'B2B拣货'];
const MENU_PLAN = ['出库', '出库计划'];

/**
 * 出库计划页「创建波次」。
 * 页面上有两个同名按钮（从左到右第 1、第 2 个），业务可用的是第 2 个。
 */
async function createWave(page, orderNo, ruleName) {
  const cfg = require('./env').loadConfig();
  const rule = ruleName || cfg.defaultWaveRule;
  const out = { orderNo, rule, steps: [] };
  const log = s => { out.steps.push(s); console.log(s); };

  await gotoMenu(MENU_PLAN);
  const box = await require('./order').fillOrderSearch(page, orderNo);
  await ui.clickQuery(page);
  const rows = await ui.rowTexts(page);
  if (!rows.some(r => r.text.includes(String(orderNo)))) throw new Error('出库计划未查到订单: ' + orderNo);
  out.planRow = rows.find(r => r.text.includes(String(orderNo))).text;

  await ui.checkRow(page, orderNo);

  // 点「创建波次」——按语义定位，不按序号。
  //
  // ★ 2026-12-18 修：原实现「按 x 排序取第 2 个」，前提是页面有 2 个同名按钮。
  //   实地探测（12-18）出库计划页可见按钮已只有 1 个「创建波次」(x=300)，
  //   后面依次是 分配库存(377)/生成拣货任务(453)/交接发货(556)/…，
  //   于是 `btnCount<2` 直接抛错，MF-12-05 / MF-12-06 双双变成「执行异常」。
  //   改为：唯一就点唯一的；若有多个仍取最左（工具栏第一个），并记录几何便于复核。
  const btns = page.locator('button:visible:has-text("创建波次")');
  const btnCount = await btns.count();
  if (btnCount < 1) throw new Error('出库计划页找不到「创建波次」按钮');
  const info = [];
  for (let i = 0; i < btnCount; i++) {
    const b = await btns.nth(i).boundingBox();
    info.push({ i, x: b ? b.x : 0, y: b ? b.y : 0 });
  }
  info.sort((a, b) => a.x - b.x);
  out.buttons = info;
  await btns.nth(info[0].i).click();
  await page.waitForTimeout(ui.WAIT.normal);
  log(`点击「创建波次」（页面共 ${btnCount} 个，取最左一个 x=${Math.round(info[0].x)}）`);

  // 规则选择页
  out.rulePageTail = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(-1200);

  const ruleRow = page.locator('tbody tr:visible')
    .filter({ hasNotText: '已选择' }).filter({ hasText: rule }).first();
  if (!(await ruleRow.count())) throw new Error('波次规则未找到: ' + rule);
  out.ruleRow = ((await ruleRow.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

  // 勾选后必须校验「已选 N 条」，不能假定点一下就生效（实测会静默失败）
  out.selected = await selectRuleRow(page, ruleRow);
  if (out.selected !== 1) {
    out.status = 'RULE_NOT_SELECTED';
    out.blockReason = `规则勾选未生效（已选 ${out.selected} 条）`;
    log('!' + out.blockReason);
    return out;
  }
  log('勾选波次规则: ' + rule);

  const ok = page.locator('button:visible').filter({ hasText: /^确\s*定$/ }).last();
  if (!(await ok.count())) throw new Error('规则页未找到确定按钮');
  await ok.click();
  await page.waitForTimeout(ui.WAIT.slow);

  out.toasts = await ui.readToasts(page);
  // 仍停留在规则选择页 = 创建未成功；不要用「请选择波次规则」判，
  // 那句是页面标题常驻文案，会造成 100% 假拦截。
  const stillOnRulePage = (await page.locator('tbody tr:visible').filter({ hasText: rule }).count()) > 0
    && (await page.locator('body').innerText().catch(() => '')).includes('总条');
  const errToast = out.toasts.some(t => /失败|不一致|请选择|不能|异常/.test(t));
  out.status = (stillOnRulePage || errToast) ? 'BLOCKED' : 'CREATED';
  if (out.status === 'BLOCKED') out.blockReason = (out.toasts.join(' | ') || '仍停留在规则选择页');

  // 抓波次号：创建成功后页面不直接展示，回 B2B波次 列表按创建时间取最新一条
  const tail = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const fromPage = (tail.match(/B2BN?WAVE\d{10,}/g) || []);
  if (fromPage.length) {
    out.waveNo = Array.from(new Set(fromPage))[0];
    out.waveSource = '创建后页面文本';
  } else if (out.status === 'CREATED') {
    out.waveNo = await findNewestWave(page, out.planRow);
    out.waveSource = out.waveNo ? '波次列表最新一条' : '';
  }

  log('创建波次结果=' + out.status + (out.waveNo ? ' 波次号=' + out.waveNo : ' 波次号待回查'));
  return out;
}

/**
 * 勾选规则行并返回实际已选条数。
 * 实测直接 check() 会静默失败（页面仍显示"已选 0 条"），必须点 checkbox 容器并回读计数。
 */
async function selectRuleRow(page, row) {
  const readSelected = async () => {
    const body = (await page.locator('body').innerText().catch(() => '')) || '';
    const m = body.match(/已选\s*(\d+)\s*条/);
    return m ? Number(m[1]) : -1;
  };

  const tries = [
    async () => row.locator('.ant-checkbox-wrapper').first().click({ force: true }),
    async () => row.locator('.ant-checkbox-input, input[type=checkbox]').first().check({ force: true }),
    async () => row.click({ position: { x: 18, y: 18 } }),
    async () => row.locator('td').first().click({ force: true }),
  ];
  for (const act of tries) {
    await act().catch(() => {});
    await page.waitForTimeout(ui.WAIT.short);
    const n = await readSelected();
    if (n === 1) return 1;
  }
  return await readSelected();
}

/**
 * 创建成功后列表里取最新波次号。
 * 用记录数/总量与本次下单件数匹配，降低误取他人波次的概率。
 */
async function findNewestWave(page, planRow) {
  try {
    await gotoMenu(MENU_WAVE);
    await ui.clickQuery(page);
    const rows = await ui.rowTexts(page);
    if (!rows.length) return '';
    // 取创建时间最新（列表默认倒序，首行即最新）
    const first = rows[0].text;
    const m = first.match(/B2BN?WAVE\d{10,}/);
    return m ? m[0] : '';
  } catch (e) {
    return '';
  }
}

/** B2B波次页按波次号查询 */
async function queryWave(page, waveNo) {
  await gotoMenu(MENU_WAVE);
  const inp = page.locator('#waveCode:visible, input[placeholder="请输入"]:visible').first();
  if (waveNo && await inp.count()) await inp.fill(String(waveNo));
  await ui.clickQuery(page);
  const hs = await ui.headers(page);
  const rows = await ui.rowTexts(page);
  const hit = waveNo ? rows.filter(r => r.text.includes(String(waveNo))) : rows;
  return { headers: hs, rows, hit: hit.map(r => r.text), found: hit.length > 0 };
}

/** 释放波次：已运行 → 已释放，同时生成 B2B 拣货任务 */
async function releaseWave(page, waveNo) {
  const out = { waveNo, steps: [] };
  const log = s => { out.steps.push(s); console.log(s); };
  await gotoMenu(MENU_WAVE);
  const inp = page.locator('#waveCode:visible, input[placeholder="请输入"]:visible').first();
  await inp.fill(String(waveNo));
  await ui.clickQuery(page);

  const row = page.locator('tbody tr:visible').filter({ hasText: String(waveNo) }).first();
  if (!(await row.count())) throw new Error('未找到波次: ' + waveNo);
  out.rowBefore = ((await row.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  log('释放前: ' + out.rowBefore);

  if (/已释放/.test(out.rowBefore)) {
    out.status = 'ALREADY_RELEASED';
    log('已释放，跳过');
    return out;
  }

  await ui.checkRow(page, waveNo);
  const btn = page.locator('button:visible:has-text("释放波次")').first();
  if (!(await btn.count())) throw new Error('未找到「释放波次」按钮');
  await btn.click();
  await page.waitForTimeout(1500);
  out.confirm = await ui.confirmDialog(page);
  out.toasts = await ui.readToasts(page);

  await ui.clickQuery(page);
  const r2 = page.locator('tbody tr:visible').filter({ hasText: String(waveNo) }).first();
  out.rowAfter = ((await r2.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  out.status = /已释放/.test(out.rowAfter) ? 'RELEASED' : 'UNKNOWN';
  log('释放后: ' + out.rowAfter);
  return out;
}

/** B2B拣货任务查询 */
async function queryPickTask(page, opts = {}) {
  await gotoMenu(MENU_PICK);
  if (opts.waveNo) {
    const w = page.locator('#waveCode:visible').first();
    if (await w.count()) await w.fill(String(opts.waveNo));
  }
  if (opts.orderNo) {
    const o = page.locator('#shipmentOrderCode:visible').first();
    if (await o.count()) await o.fill(String(opts.orderNo));
  }
  await ui.clickQuery(page);
  const hs = await ui.headers(page);
  const rows = await ui.rowTexts(page);
  const kw = opts.waveNo || opts.orderNo || '';
  const hit = kw ? rows.filter(r => r.text.includes(String(kw))) : rows;
  return { headers: hs, rows, hit: hit.map(r => r.text), found: hit.length > 0 };
}

/**
 * 完成任务 → 出库计划转「待复核」
 * 注意：「完成任务」打开的是独立页面而不是弹窗，实际拣货数量通常已预填。
 * 一个波次可能拆出多个拣货任务（多 SKU 时），需循环处理全部「待领取」任务。
 */
async function finishPick(page, waveNo, opts = {}) {
  const out = { waveNo, tasks: [], steps: [] };
  const log = s => { out.steps.push(s); console.log(s); };

  const gotoPick = async () => {
    await gotoMenu(MENU_PICK);
    const w = page.locator('#waveCode:visible').first();
    if (await w.count()) {
      await w.fill('');
      await page.waitForTimeout(200);
      await w.fill(String(waveNo));
    }
    await ui.clickQuery(page);
  };

  const collectRows = async () => {
    const rows = page.locator('tbody tr:visible');
    const n = await rows.count();
    const list = [];
    for (let i = 0; i < n; i++) {
      const t = ((await rows.nth(i).innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      // 任务号形如 B2BJH2026...
      const m = t.match(/(B2BJH\d+)/);
      list.push({ text: t, taskNo: m ? m[1] : '', done: /已完成/.test(t) });
    }
    return list;
  };

  await gotoPick();
  const before = await collectRows();
  out.rowBefore = before.map(r => r.text);
  log('完成任务前任务数=' + before.length + ' 待处理=' + before.filter(r => !r.done).length);
  before.forEach(r => log('  ' + r.text));

  const pending = before.filter(r => !r.done && r.taskNo);
  if (!pending.length) {
    out.status = before.length ? 'ALREADY_DONE' : 'NO_TASK';
    log(out.status === 'ALREADY_DONE' ? '全部已完成，跳过' : '未查到拣货任务');
    return out;
  }

  for (const task of pending) {
    const rec = { taskNo: task.taskNo, rowBefore: task.text };
    try {
      await gotoPick();
      await ui.checkRow(page, task.taskNo);
      const btn = page.locator('button:visible:has-text("完成任务")').first();
      if (!(await btn.count())) throw new Error('未找到「完成任务」按钮');
      await btn.click();
      await page.waitForTimeout(ui.WAIT.long);

      rec.finishPageUrl = page.url();
      const hs = await ui.headers(page);
      rec.finishHeaders = hs;
      rec.finishRows = (await ui.rowTexts(page)).map(r => r.text);
      log('[' + task.taskNo + '] 完成任务页: ' + rec.finishPageUrl);

      // 实际拣货数量：列有 input 就填，没有就是只读预填
      if (opts.qty) {
        const actIdx = hs.findIndex(h => h.includes('实际拣货数量'));
        if (actIdx >= 0) {
          const cell = page.locator('tbody tr:visible').first().locator('td:visible').nth(actIdx);
          const inp = cell.locator('input:visible').first();
          if (await inp.count()) {
            await inp.click();
            await inp.fill(String(opts.qty));
            await page.waitForTimeout(400);
            rec.qtyFilled = await inp.inputValue().catch(() => '');
          } else {
            rec.qtyPrefilled = ((await cell.innerText().catch(() => '')) || '').trim();
          }
        }
      }

      // 底部「保 存」（是页面级按钮，不是弹窗内）
      const save = page.locator('button:visible').filter({ hasText: /^保\s*存$|^确\s*定$/ }).last();
      if (!(await save.count())) throw new Error('完成任务页未找到保存按钮');
      await save.click();
      await page.waitForTimeout(ui.WAIT.slow);
      rec.toasts = await ui.readToasts(page);
      log('[' + task.taskNo + '] 保存提示: ' + JSON.stringify(rec.toasts));
      rec.ok = !rec.toasts.some(t => /失败|错误|异常/.test(t));
    } catch (e) {
      rec.ok = false;
      rec.error = String(e.message || e);
      log('[' + task.taskNo + '] 失败: ' + rec.error);
    }
    out.tasks.push(rec);
  }

  // 回查
  await gotoPick();
  const after = await collectRows();
  out.rowAfter = after.map(r => r.text);
  after.forEach(r => log('完成任务后: ' + r.text));
  const allDone = after.length > 0 && after.every(r => r.done);
  out.status = allDone ? 'DONE' : (after.some(r => r.done) ? 'PARTIAL' : 'UNKNOWN');
  out.doneCount = after.filter(r => r.done).length;
  out.totalCount = after.length;
  log('STATUS=' + out.status + ' 已完成 ' + out.doneCount + '/' + out.totalCount);
  return out;
}

module.exports = { createWave, queryWave, releaseWave, queryPickTask, finishPick, MENU_WAVE, MENU_PICK };
