#!/usr/bin/env node
/**
 * WMS PC 后台操作 CLI（唯一入口）
 *
 * 用法：node wms.js <命令> [参数]
 * 详细说明见 SKILL.md / references/01-命令手册.md
 */
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./lib/env');

const COMMANDS = {
  // 会话
  'login': { run: cmdLogin, desc: '注入 runtime/storage.json 恢复登录态并探活' },
  'probe': { run: cmdProbe, desc: '当前页面/登录态探活' },
  // 出库订单
  'order-create': { run: cmdOrderCreate, desc: '新建出库订单 --sku --qty | --items sku:qty,sku:qty [--order] [--no-save]' },
  'order-query': { run: cmdOrderQuery, desc: '查出库订单 --order' },
  'plan-query': { run: cmdPlanQuery, desc: '查出库计划（含配货模式列）--order' },
  // 波次与拣货
  'wave-create': { run: cmdWaveCreate, desc: '创建波次 --order [--rule]' },
  'wave-query': { run: cmdWaveQuery, desc: '查波次状态 --wave' },
  'wave-release': { run: cmdWaveRelease, desc: '释放波次（生成拣货任务）--wave' },
  'pick-query': { run: cmdPickQuery, desc: '查拣货任务 --wave | --order' },
  'pick-finish': { run: cmdPickFinish, desc: '完成任务（推进到待复核）--wave [--qty]' },
  // 一条龙
  'flow': { run: cmdFlow, desc: '全链路：下单→建波次→释放→拣货完成→核对待复核' },
  // 配货模式
  'alloc-query': { run: cmdAllocQuery, desc: '查配货模式 [--code] [--name] [--state]' },
  'alloc-add': { run: cmdAllocAdd, desc: '新增配货模式 --code --name --priority [--mode] [--sql]' },
  'alloc-edit': { run: cmdAllocEdit, desc: '查看/编辑配货模式 --code [--set k=v] [--dry]' },
  'alloc-toggle': { run: cmdAllocToggle, desc: '启用/停用配货模式 --code --state enable|disable' },
  'alloc-refcheck': { run: cmdAllocRefCheck, desc: '校验引用保护（按钮态 + hover TAG + 保存/禁用拦截）--code' },
  'alloc-marking': { run: cmdAllocMarking, desc: '验证下单打标 --sku --qty [--order] [--expect]' },
  // SKU
  'sku-query': { run: cmdSkuQuery, desc: '查 SKU 档案与箱规 --sku' },
  'sku-split': { run: cmdSkuSplit, desc: '按档案箱规折算整数/零数 --sku --qty' },
};

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function saveReport(name, data) {
  const cfg = loadConfig();
  const p = path.join(cfg.outputDir, name + '.json');
  fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
  return p;
}

function print(data, tail) {
  console.log(JSON.stringify(data, null, 2).slice(0, tail || 4000));
}

async function withPage(fn, opts = {}) {
  const { getPage, closeBrowser } = require('./lib/session');
  const page = await getPage(opts);
  try { return await fn(page); }
  finally { if (opts.keep !== true) await closeBrowser(); }
}

/* ---------------- 会话 ---------------- */

async function cmdLogin() {
  const { restoreLogin, getPage, closeBrowser } = require('./lib/session');
  const r = await restoreLogin();
  const page = await getPage();
  await page.goto(loadConfig().baseUrl + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const url = page.url();
  const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const result = {
    ...r, url,
    loginRedirect: /\/login|欢迎页|请登录/.test(url + body),
    bodyTail: body.slice(-300),
  };
  await closeBrowser();
  print(result, 1500);
  return result;
}

async function cmdProbe() {
  return withPage(async (page) => {
    const cfg = loadConfig();
    const r = {
      baseUrl: cfg.baseUrl,
      profile: cfg.browserProfile,
      snapshotExists: fs.existsSync(cfg.storageSnapshot),
      url: page.url(),
    };
    await page.goto(cfg.baseUrl + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    r.afterUrl = page.url();
    r.loggedIn = !/\/login/.test(r.afterUrl);
    print(r, 1500);
    return r;
  });
}

/* ---------------- 出库订单 ---------------- */

async function cmdOrderCreate(a) {
  const sku = a.sku || 'SKU2405080001001';
  const qty = a.qty || a['req-qty'] || '11';
  const orderNo = a.order || ('E2E' + Date.now().toString().slice(-9));
  // 多 SKU：--items "SKU2405080001001:31,202603311455:31"
  let items;
  if (typeof a.items === 'string' && a.items.trim()) {
    items = a.items.split(',').map(s => s.trim()).filter(Boolean).map(pair => {
      const [s, q] = pair.split(':');
      if (!s || !q) throw new Error('--items 格式应为 sku:qty,sku:qty，收到: ' + pair);
      return { sku: s.trim(), qty: q.trim() };
    });
  }
  return withPage(async (page) => {
    const { createOrder } = require('./lib/order');
    const out = await createOrder(page, {
      orderNo, sku, reqQty: qty, items,
      owner: a.owner, salesPlatform: a.platform, docType: a.docType,
      carrier: a.carrier, consignee: a.consignee, telephone: a.tel, address: a.addr,
      save: a['no-save'] !== true,
    });
    const p = saveReport('order-create-' + orderNo, out);
    console.log('REPORT=' + p);
    console.log('ORDER=' + orderNo + ' STATUS=' + out.status + ' REQ=' + out.reqFilled);
    return out;
  });
}

async function cmdOrderQuery(a) {
  if (!a.order) throw new Error('需要 --order');
  return withPage(async (page) => {
    const { queryOrder } = require('./lib/order');
    const out = await queryOrder(page, a.order);
    saveReport('order-query-' + a.order, out);
    console.log('FOUND=' + out.found + ' ROWS=' + out.rows.length);
    out.hit.forEach(t => console.log('  ' + t));
    if (!out.found) console.log('  (未命中，表头=' + JSON.stringify(out.headers) + ')');
    return out;
  });
}

async function cmdPlanQuery(a) {
  if (!a.order) throw new Error('需要 --order');
  return withPage(async (page) => {
    const { queryPlan } = require('./lib/order');
    const out = await queryPlan(page, a.order);
    saveReport('plan-query-' + a.order, out);
    console.log('FOUND=' + out.found + ' 配货模式=' + JSON.stringify(out.planMode) + ' 状态=' + out.statusText);
    out.hit.forEach(t => console.log('  ' + t));
    return out;
  });
}

/* ---------------- 波次 / 拣货 ---------------- */

async function cmdWaveCreate(a) {
  if (!a.order) throw new Error('需要 --order');
  return withPage(async (page) => {
    const { createWave } = require('./lib/wave');
    const out = await createWave(page, a.order, a.rule);
    saveReport('wave-create-' + a.order, out);
    console.log('STATUS=' + out.status + ' WAVE=' + out.waveNo + (out.blockReason ? ' 拦截:' + out.blockReason : ''));
    return out;
  });
}

async function cmdWaveQuery(a) {
  return withPage(async (page) => {
    const { queryWave } = require('./lib/wave');
    const out = await queryWave(page, a.wave);
    saveReport('wave-query-' + (a.wave || 'all'), out);
    console.log('FOUND=' + out.found);
    out.hit.forEach(t => console.log('  ' + t));
    return out;
  });
}

async function cmdWaveRelease(a) {
  if (!a.wave) throw new Error('需要 --wave');
  return withPage(async (page) => {
    const { releaseWave } = require('./lib/wave');
    const out = await releaseWave(page, a.wave);
    saveReport('wave-release-' + a.wave, out);
    console.log('STATUS=' + out.status + ' 提示=' + JSON.stringify(out.toasts || []));
    return out;
  });
}

async function cmdPickQuery(a) {
  return withPage(async (page) => {
    const { queryPickTask } = require('./lib/wave');
    const out = await queryPickTask(page, { waveNo: a.wave, orderNo: a.order });
    saveReport('pick-query-' + (a.wave || a.order || 'all'), out);
    console.log('FOUND=' + out.found + ' 行数=' + out.rows.length);
    out.hit.forEach(t => console.log('  ' + t));
    if (!out.found && out.rows.length === 0) {
      console.log('  (空) 若波次为「已运行」请先 wave-release，未释放不会生成拣货任务');
    }
    return out;
  });
}

async function cmdPickFinish(a) {
  if (!a.wave) throw new Error('需要 --wave');
  return withPage(async (page) => {
    const { finishPick } = require('./lib/wave');
    const out = await finishPick(page, a.wave, { qty: a.qty });
    saveReport('pick-finish-' + a.wave, out);
    console.log('STATUS=' + out.status + ' 提示=' + JSON.stringify(out.toasts || []));
    return out;
  });
}

/* ---------------- 全链路 ---------------- */

async function cmdFlow(a) {
  const sku = a.sku || 'SKU2405080001001';
  const qty = String(a.qty || a['req-qty'] || '11');
  const orderNo = a.order || ('MK' + Date.now().toString().slice(-9));
  const steps = [];
  const out = { orderNo, sku, qty, steps, startedAt: new Date().toISOString() };

  const push = (name, data) => {
    const brief = Object.assign({ step: name }, data);
    steps.push(brief);
    console.log(`\n=== ${name} ===`);
    console.log(JSON.stringify(data, null, 2).slice(0, 1800));
  };

  let r = out;
  try {
    r = await withPage(async (page) => {
      const order = require('./lib/order');
      const wave = require('./lib/wave');

      // 0. 箱规基线（整箱/零数折算依据，按档案实时值）
      try {
        const skuLib = require('./lib/sku');
        const skuRec = await skuLib.querySku(page, sku);
        out.boxSize = skuRec.boxRule || null;
        out.boxSource = skuRec.source;
        out.boxQueriedAt = skuRec.queriedAt;
        out.boxSplit = out.boxSize ? skuLib.splitByBox(qty, out.boxSize) : null;
        push('sku-archive', {
          sku, boxSize: out.boxSize, boxSource: out.boxSource,
          unitDesc: skuRec.unitDesc, split: out.boxSplit,
        });
      } catch (e) {
        push('sku-archive', { warning: '箱规读取失败，跳过折算校验: ' + e.message });
      }

      // 1. 下单
      const o = await order.createOrder(page, { orderNo, sku, reqQty: qty });
      push('order-create', { status: o.status, reqFilled: o.reqFilled, toasts: o.toasts });
      if (o.status !== 'SAVED') throw new Error('下单失败: ' + (o.saveError || o.status));

      // 2. 出库计划确认存在
      const plan = await order.queryPlan(page, orderNo);
      push('plan-query', { found: plan.found, planMode: plan.planMode, statusText: plan.statusText });
      if (!plan.found) throw new Error('出库计划未生成: ' + orderNo);
      out.planMode = plan.planMode;

      // 3. 创建波次
      const w = await wave.createWave(page, orderNo, a.rule);
      push('wave-create', { status: w.status, waveNo: w.waveNo, blockReason: w.blockReason });
      if (w.status !== 'CREATED') throw new Error('创建波次失败: ' + (w.blockReason || w.status));
      if (!w.waveNo) throw new Error('波次已创建但未取到波次号，请用 wave-query 手工确认后再继续');
      out.waveNo = w.waveNo;

      // 4. 释放波次（关键：不释放就没有拣货任务）
      const rel = await wave.releaseWave(page, w.waveNo);
      push('wave-release', { status: rel.status, rowAfter: rel.rowAfter });
      if (rel.status !== 'RELEASED' && rel.status !== 'ALREADY_RELEASED') throw new Error('释放波次失败: ' + rel.status);

      // 5. 拣货完成任务
      const fin = await wave.finishPick(page, w.waveNo, { qty });
      push('pick-finish', { status: fin.status, toasts: fin.toasts });
      if (fin.status !== 'DONE' && fin.status !== 'ALREADY_DONE') throw new Error('完成任务失败: ' + fin.status);

      // 6. 出库计划应转待复核
      const plan2 = await order.queryPlan(page, orderNo);
      push('plan-after', { found: plan2.found, statusText: plan2.statusText, planMode: plan2.planMode });
      out.finalStatus = plan2.statusText;
      out.readyForReview = /待复核/.test(plan2.statusText) || /待复核/.test((plan2.hit || []).join(' '));

      out.status = out.readyForReview ? 'OK' : 'NOT_READY';
      return out;
    }, { keep: false });
  } catch (e) {
    // 任一步失败也要留报告，否则无法定位卡在哪
    out.status = 'ERROR';
    out.error = e && e.message ? e.message : String(e);
    out.failedAt = (steps[steps.length - 1] || {}).step || 'unknown';
    out.finishedAt = new Date().toISOString();
    const p = saveReport('flow-' + orderNo, out);
    console.error('\n[FLOW FAILED] 停在第 ' + steps.length + ' 步：' + out.failedAt);
    console.error('原因: ' + out.error);
    console.error('已完成: ' + steps.map(s => s.step).join(' → '));
    console.error('REPORT=' + p);
    return out;
  }

  r.steps = steps;
  r.finishedAt = new Date().toISOString();
  const p = saveReport('flow-' + orderNo, r);
  console.log('\n=== SUMMARY ===');
  console.log(`ORDER=${r.orderNo} WAVE=${r.waveNo || '-'} 配货模式=${r.planMode || '-'} 状态=${r.finalStatus || '-'}`);
  console.log('READY_FOR_REVIEW=' + r.readyForReview + '  STATUS=' + r.status);
  console.log('REPORT=' + p);
  if (!r.readyForReview) {
    console.log('排查提示：① 波次是否已释放（已运行不会生成拣货任务）② 配货模式是否为「按波次复核」③ 作业流程是否点亮复核');
  }
  return r;
}

/* ---------------- 配货模式 ---------------- */

async function cmdAllocQuery(a) {
  return withPage(async (page) => {
    const alloc = require('./lib/alloc');
    const out = await alloc.query(page, { code: a.code, name: a.name, priority: a.priority });
    if (a.state) {
      const want = a.state === 'disable' ? '停用' : '启用';
      out.rows = out.rows.filter(r => r.text.includes(want));
      out.count = out.rows.length;
    }
    saveReport('alloc-query-' + (a.code || a.name || 'all'), out);
    console.log('COUNT=' + out.count + (out.empty ? ' (暂无数据)' : ''));
    console.log('HEADERS=' + JSON.stringify(out.headers));
    out.rows.slice(0, 20).forEach(r => console.log('  ' + r.text));
    return out;
  });
}

async function cmdAllocAdd(a) {
  if (!a.code || !a.name) throw new Error('需要 --code 和 --name');
  const sql = a.sql ? String(a.sql).split(';').map(s => {
    const m = s.trim().match(/^(.+?)\s*(!=|=)\s*(.*)$/);
    return m ? { field: m[1].trim(), op: m[2], value: m[3].trim() } : null;
  }).filter(Boolean) : [];
  return withPage(async (page) => {
    const alloc = require('./lib/alloc');
    const out = await alloc.add(page, {
      code: a.code, name: a.name,
      priority: a.priority !== undefined ? a.priority : '10',
      remark: a.remark !== undefined ? a.remark : '自动化新增',
      reviewMode: a.mode || '波次复核',
      valid: a.valid === '0' ? false : true,
      sql,
    });
    saveReport('alloc-add-' + a.code, out);
    console.log('STATUS=' + out.status + ' 提示=' + JSON.stringify(out.save.toasts || []));
    console.log('INPUT=' + JSON.stringify(out.inputValues));
    return out;
  });
}

async function cmdAllocEdit(a) {
  if (!a.code) throw new Error('需要 --code');
  const patch = {};
  if (a.set) {
    for (const pair of String(a.set).split(',')) {
      const [k, ...rest] = pair.split('=');
      if (k && rest.length) patch[k.trim()] = rest.join('=').trim();
    }
  }
  return withPage(async (page) => {
    const alloc = require('./lib/alloc');
    if (a.dry === true || Object.keys(patch).length === 0) {
      const out = await alloc.openEdit(page, a.code);
      // 立即关闭弹窗，不产生任何修改
      await page.keyboard.press('Escape').catch(() => {});
      saveReport('alloc-edit-open-' + a.code, out);
      console.log('FOUND=' + out.found + ' 弹窗=' + out.modalOpened + ' 状态=' + out.state);
      console.log('带出值=' + JSON.stringify(out.values));
      console.log('编码只读=' + out.codeReadonly);
      console.log('行内按钮=' + JSON.stringify((out.buttons || []).map(b => ({ t: b.text, cls: b.cls.slice(0, 40), aria: b.ariaDisabled, pe: b.pointerEvents }))));
      return out;
    }
    const out = await alloc.saveEdit(page, a.code, patch);
    saveReport('alloc-edit-' + a.code, out);
    console.log('STATUS=' + out.status + ' 提示=' + JSON.stringify((out.save && out.save.toasts) || []));
    if (out.status === 'BLOCKED') {
      console.log('页面命中=' + JSON.stringify(out.bodyHit));
      console.log('提示：被出库单据引用且单据未完成时，保存应被拦截，这是设计行为（快照保护）。');
    }
    return out;
  });
}

async function cmdAllocToggle(a) {
  if (!a.code) throw new Error('需要 --code');
  const state = a.state || 'disable';
  return withPage(async (page) => {
    const alloc = require('./lib/alloc');
    const out = await alloc.toggleState(page, a.code, state);
    saveReport('alloc-toggle-' + a.code, out);
    console.log(`状态 ${out.stateBefore} → ${out.stateAfter}  期望=${out.want}  STATUS=${out.status}`);
    console.log('toasts=' + JSON.stringify(out.toasts || []));
    if (out.bodyHit && out.bodyHit.hit) console.log('页面命中=' + JSON.stringify(out.bodyHit));
    if (out.status === 'MISMATCH') {
      console.log('提示：状态未变为期望值。若配有被未完成出库单引用，禁用会被拦下，这是设计行为；');
      console.log('      确认拦截时看上面的提示原文，不要只看状态。');
    }
    return out;
  });
}

/** 引用保护验收：需求要求「按钮不可用 + hover TAG」双条件 */
async function cmdAllocRefCheck(a) {
  if (!a.code) throw new Error('需要 --code');
  return withPage(async (page) => {
    const alloc = require('./lib/alloc');
    const open = await alloc.openEdit(page, a.code);
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(600);

    const checks = [];
    const editBtn = open.found
      ? await (async () => {
        await alloc.openList(page);
        const e = page.locator('#modeCode').first(); if (await e.count()) await e.fill(String(a.code));
        await require('./lib/ui').clickQuery(page);
        const r = page.locator('tbody tr:visible').filter({ hasText: String(a.code) }).first();
        return r.locator('a:visible, span:visible, button:visible').filter({ hasText: /^编\s*辑$/ }).last();
      })() : null;

    if (editBtn && await editBtn.count()) {
      const aria = await editBtn.getAttribute('aria-disabled');
      const disabledProp = await editBtn.isDisabled().catch(() => false);
      const cls = (await editBtn.getAttribute('class')) || '';
      const style = await editBtn.evaluate(el => {
        const s = getComputedStyle(el);
        return { pointerEvents: s.pointerEvents, cursor: s.cursor, color: s.color, opacity: s.opacity };
      }).catch(() => ({}));
      const tip = await alloc.hasTooltip(page, editBtn);

      checks.push({ item: '编辑按钮 aria-disabled', value: aria, expect: 'true', pass: String(aria) === 'true' });
      checks.push({ item: '编辑按钮 disabled 属性', value: disabledProp, expect: true, pass: disabledProp === true });
      checks.push({ item: '编辑按钮 disabled class', value: /disabled/.test(cls), expect: true, pass: /disabled/.test(cls) });
      checks.push({ item: '编辑按钮 pointer-events', value: style.pointerEvents, expect: 'none', pass: style.pointerEvents === 'none' });
      checks.push({ item: '编辑按钮 cursor', value: style.cursor, expect: 'not-allowed', pass: style.cursor === 'not-allowed' });
      checks.push({ item: 'hover 出现 TAG', value: tip.tips.join(' / ') || '(无)', expect: '当前配货模式里，正在使用中，不支持更新', pass: tip.tips.length > 0 });

      const buttonsDisabled = checks.slice(0, 6).every(c => c.pass);
      const tagOk = tip.tips.some(t => /正在使用中|不支持更新/.test(t));

      // 保存侧拦截（真正生效的保护）
      const saveRes = await alloc.saveEdit(page, a.code, { remark: 'REFCHECK-' + Date.now() });
      const saveBlocked = saveRes.status === 'BLOCKED'
        || saveRes.status === 'BLOCKED_DISABLED'
        || (saveRes.save && (saveRes.save.toasts || []).some(t => /使用中|不支持/.test(t)))
        || (saveRes.bodyHit && saveRes.bodyHit.hit);

      const result = {
        code: a.code, buttons: open.buttons, hover: tip, checks,
        buttonsDisabled, tagOk,
        saveBlocked, saveStatus: saveRes.status,
        saveDisabled: !!saveRes.saveDisabled,
        saveToasts: (saveRes.save && saveRes.save.toasts) || [],
        verdict: (buttonsDisabled && tagOk) ? 'PASS' : (saveBlocked ? 'DEFECT_UI_ONLY' : 'FAIL'),
        note: '需求要求「按钮不可用 + hover TAG」。DEFECT_UI_ONLY 表示按钮态未实现，仅靠保存时拦截兜底。',
      };
      saveReport('alloc-refcheck-' + a.code, result);
      console.log(JSON.stringify(result, null, 2).slice(0, 3000));
      return result;
    }
    console.log('未找到编辑按钮，可能是列表结构改版');
    return { code: a.code, found: false };
  });
}

/** 下单打标验证：同一 SKU/数量下单，看配货模式列命中哪个模式 */
async function cmdAllocMarking(a) {
  const sku = a.sku || 'SKU2405080001001';
  const qty = String(a.qty || '11');
  const orderNo = a.order || ('MK' + Date.now().toString().slice(-9));
  return withPage(async (page) => {
    const order = require('./lib/order');
    const o = await order.createOrder(page, { orderNo, sku, reqQty: qty });
    const plan = await order.queryPlan(page, orderNo);
    const r = {
      orderNo, sku, qty,
      saveStatus: o.status, saveToasts: o.toasts,
      found: plan.found, planRow: plan.hit[0] || '', planMode: plan.planMode, statusText: plan.statusText,
      expect: a.expect || null,
      pass: a.expect ? String(plan.planMode).includes(String(a.expect)) : undefined,
    };
    saveReport('alloc-marking-' + orderNo, r);
    console.log(`ORDER=${orderNo} 配货模式=${JSON.stringify(r.planMode)} 状态=${r.statusText}`);
    if (a.expect) console.log(`期望含「${a.expect}」→ ${r.pass ? 'PASS' : 'FAIL'}`);
    console.log('提示：同一 SKU/数量打标应确定。若同一配置下命中不稳定，先核对是否有同优先级的多条启用规则。');
    return r;
  });
}

/* ---------------- SKU ---------------- */

async function cmdSkuQuery(a) {
  if (!a.sku) throw new Error('需要 --sku');
  return withPage(async (page) => {
    const sku = require('./lib/sku');
    const out = await sku.querySku(page, a.sku);
    saveReport('sku-' + a.sku, out);
    console.log('箱规=' + JSON.stringify(out.fields['箱规']) + ' 温层=' + JSON.stringify(out.fields['温层']) + ' 拆零=' + JSON.stringify(out.fields['是否拆零']));
    console.log('字段=' + JSON.stringify(out.fields));
    console.log('查询时间=' + out.queriedAt);
    return out;
  });
}

async function cmdSkuSplit(a) {
  if (!a.sku || !a.qty) throw new Error('需要 --sku 和 --qty');
  return withPage(async (page) => {
    const sku = require('./lib/sku');
    const rec = await sku.querySku(page, a.sku);
    const box = rec.boxRule;
    if (!box) throw new Error('档案未取到箱规，无法折算。档案字段=' + JSON.stringify(rec.fields));
    const split = sku.splitByBox(a.qty, box);
    const r = {
      sku: a.sku, boxSize: box, boxSource: rec.source, unitDesc: rec.unitDesc,
      queriedAt: rec.queriedAt, ...split,
    };
    saveReport('sku-split-' + a.sku + '-' + a.qty, r);
    console.log(`SKU=${a.sku} 箱规=${box}（${rec.unitDesc || '-'}，来源：${rec.source}）`);
    console.log(`请求=${a.qty} → 整数=${split.integer} 零数=${split.remainder} 货品总数=${split.total}`);
    console.log(`查询时间=${rec.queriedAt}`);
    if (rec.boxRuleConflict) console.log('! 箱规来源冲突=' + JSON.stringify(rec.boxRuleConflict));
    return r;
  });
}

/* ---------------- 入口 ---------------- */

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    console.log('WMS PC 后台操作 CLI\n');
    console.log('用法: node wms.js <命令> [--key value ...]\n');
    for (const [k, v] of Object.entries(COMMANDS)) console.log(`  ${k.padEnd(16)} ${v.desc}`);
    console.log('\n示例:');
    console.log('  node wms.js login');
    console.log('  node wms.js sku-split --sku SKU2405080001001 --qty 11');
    console.log('  node wms.js flow --sku SKU2405080001001 --qty 11');
    console.log('  node wms.js alloc-refcheck --code DP03');
    return;
  }
  const def = COMMANDS[cmd];
  if (!def) {
    console.error('未知命令: ' + cmd + '\n可用: ' + Object.keys(COMMANDS).join(', '));
    process.exit(1);
  }
  const args = parseArgs(argv.slice(1));
  try {
    await def.run(args);
  } catch (e) {
    console.error('\n[ERROR] ' + (e && e.message ? e.message : e));
    if (process.env.WMS_DEBUG === '1' && e.stack) console.error(e.stack);
    process.exitCode = 1;
    try { const { closeBrowser } = require('./lib/session'); await closeBrowser(); } catch (_) {}
  }
}

main();
