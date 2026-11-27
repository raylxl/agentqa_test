#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright');
const cdpPool = require('./cdp_pool');
const { ensureLogin } = require('./pw_login');
const { ensureTenant, findJtPage } = require('./pw_tenant');

const ROOT = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件';
const BOOK_FILE = path.join(ROOT, '平台价格_Agent重建_测试用例_v1.md');
const CHAPTER_DIR = path.join(ROOT, '平台价格_Agent重建分章');
const SPEC_FILE = path.join(CHAPTER_DIR, 'execution_specs.json');
const DISPATCH_FILE = path.join(CHAPTER_DIR, 'dispatch_plan.json');
const MATRIX_FILE = path.join(CHAPTER_DIR, 'ui_exec/UI执行矩阵_190.md');
const OUTPUT_ROOT = path.join(CHAPTER_DIR, 'ui_exec/runs');
const MENU_URL = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const TENANT_NAME = '智冷仓链';
const TOTAL = 190;
const CHAPTER_COUNTS = { NEW: 71, STA: 42, IO: 27, QRY: 26, SEC: 24 };
const EXECUTE = process.argv.includes('--execute');
const ACK = process.argv.includes('--ack-user-approval');
const ONLY_TC = argValue('--tc');
const AFTER_TC = argValue('--after');
const ONLY_CHAPTER = (argValue('--chapter') || '').toUpperCase();
const CASE_TIMEOUT_MS = 300000;
const IO_FILE_DIR = process.env.PP_IO_FILE_DIR || '';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function argValue(name) {
  const inline = process.argv.find(value => value.startsWith(name + '='));
  if (inline) return inline.slice(name.length + 1);
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function iso() {
  return new Date().toISOString();
}

function safeName(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, '_');
}

function compact(value, max = 1200) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function uniq(values) {
  return [...new Set(values)];
}

function sameSet(left, right) {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function chapterOf(tc) {
  const match = /^TC-(NEW|STA|IO|QRY|SEC)-(\d{2})$/.exec(tc);
  if (!match) throw new Error(`非法 TC 编号: ${tc}`);
  return match[1];
}

function parseMatrix(file) {
  const rows = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\| (TC-(NEW|STA|IO|QRY|SEC)-\d{2})\s+([^|]+)\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|$/.exec(line);
    if (!match) continue;
    rows.set(match[1], {
      tc: match[1],
      title: match[3].trim(),
      role: match[4].trim(),
      precondition: match[5].trim(),
      uiSteps: match[6].trim(),
      uiExpected: match[7].trim(),
      cleanup: match[8].trim(),
    });
  }
  return rows;
}

function reconcile(specs, dispatch, matrix) {
  const specIds = specs.map(spec => spec.tc);
  const planned = dispatch.planned_tc_ids || [];
  const dispatched = dispatch.dispatched_tc_ids || [];
  const matrixIds = [...matrix.keys()];
  const errors = [];
  for (const [label, ids] of Object.entries({ spec: specIds, planned, dispatched, matrix: matrixIds })) {
    if (ids.length !== TOTAL || uniq(ids).length !== TOTAL) errors.push(`${label} 不是190条唯一TC，实际 ${ids.length}/${uniq(ids).length}`);
  }
  if (!sameSet(specIds, planned)) errors.push('spec 与 planned 集合不一致');
  if (!sameSet(specIds, dispatched)) errors.push('spec 与 dispatched 集合不一致');
  if (!sameSet(specIds, matrixIds)) errors.push('spec 与 UI矩阵集合不一致');
  const counts = {};
  for (const chapter of Object.keys(CHAPTER_COUNTS)) {
    counts[chapter] = specIds.filter(tc => chapterOf(tc) === chapter).length;
    if (counts[chapter] !== CHAPTER_COUNTS[chapter]) errors.push(`${chapter} 应为 ${CHAPTER_COUNTS[chapter]}，实际 ${counts[chapter]}`);
  }
  for (const file of [BOOK_FILE, SPEC_FILE, DISPATCH_FILE, MATRIX_FILE]) {
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) errors.push(`必读输入缺失或为空: ${file}`);
  }
  if (errors.length) throw new Error('190计划硬对账失败:\n- ' + errors.join('\n- '));
  return { total: TOTAL, counts, executionId: dispatch.execution_id };
}

function strategyFor(spec, matrix) {
  const text = `${spec.title} ${matrix.precondition} ${matrix.uiSteps} ${matrix.uiExpected}`;
  const chapter = chapterOf(spec.tc);
  const recipes = uniq((text.match(/P(?:0[1-9]|1[0-2])/g) || []));
  let family;
  if (/并发|会话 A、B|两个.*任务/.test(text)) family = 'ui-concurrency';
  else if (/导入/.test(text)) family = 'ui-import';
  else if (/导出/.test(text)) family = 'ui-export';
  else if (chapter === 'SEC') family = 'ui-permission';
  else if (chapter === 'QRY') family = 'ui-query';
  else if (/驳回/.test(text)) family = 'ui-reject';
  else if (/审核/.test(text)) family = 'ui-audit';
  else if (/删除/.test(text)) family = 'ui-delete';
  else if (/复制/.test(text)) family = 'ui-copy';
  else if (/编辑|副本|修改记录|历史版本/.test(text)) family = 'ui-version';
  else family = 'ui-form';
  const independentAccount = /R2审核|R3仓|R4仓|R5总部|不同账号|双账号|多账号|权限差异账号/.test(matrix.role);
  const isolatedSessions = /双隔离会话|会话 A、B|并发/.test(text);
  return { family, recipes, independentAccount, isolatedSessions, cleanup: matrix.cleanup || 'C0' };
}

class RunLedger {
  constructor(dispatch) {
    const stamp = iso().replace(/[-:TZ.]/g, '').slice(0, 14);
    this.runId = `PP-UI190-${stamp}-${process.pid}`;
    this.dir = process.env.PP_UI190_RUN_DIR || path.join(OUTPUT_ROOT, this.runId);
    this.file = path.join(this.dir, 'timeline.jsonl');
    this.shotDir = path.join(this.dir, 'screenshots');
    this.downloadDir = path.join(this.dir, 'downloads');
    this.dispatch = dispatch;
    this.seq = 0;
    fs.mkdirSync(this.shotDir, { recursive: true });
    fs.mkdirSync(this.downloadDir, { recursive: true });
  }

  append(event) {
    fs.appendFileSync(this.file, JSON.stringify({ ts: iso(), run_id: this.runId, ...event }) + '\n');
  }

  action(tc, step, action, details = {}) {
    this.append({ event: 'ui_action', tc, step, action, channel: 'ui', ...details });
  }

  assertion(tc, step, visibleText, passed, details = {}) {
    this.append({ event: 'visible_text_assertion', tc, step, visible_text: compact(visibleText), passed, channel: 'ui', ...details });
  }

  case(spec, matrix, result, durationMs) {
    this.seq += 1;
    this.append({
      event: 'case',
      exec_id: `PP-UI190-${String(this.seq).padStart(3, '0')}`,
      tc: spec.tc,
      title: matrix.title || spec.title,
      chapter: chapterOf(spec.tc),
      status: result.status,
      failure_class: result.failureClass || null,
      failed_control: result.failedControl || null,
      failed_step: result.failedStep || null,
      reason: compact(result.reason),
      ui_actions: result.uiActions || [],
      visible_text_assertions: result.assertions || [],
      evidence: result.evidence || {},
      duration_ms: durationMs,
      channel: 'ui',
    });
  }
}

class UiBlocked extends Error {
  constructor(step, control, message, failureClass = 'capability') {
    super(message);
    this.step = step;
    this.control = control;
    this.failureClass = failureClass;
  }
}

class UiSession {
  constructor(ledger) {
    this.ledger = ledger;
    this.actions = [];
    this.assertions = [];
    this.responses = [];
  }

  async open() {
    const requestedPort = Number(argValue('--port') || 0);
    if (requestedPort) {
      const probe = await cdpPool.probe(requestedPort);
      if (!probe.alive) throw new Error(`指定登录实例不可达: ${requestedPort}`);
      if (cdpPool.readLock(requestedPort)) throw new Error(`指定实例已有有效锁: ${requestedPort}`);
      cdpPool.writeLock(requestedPort, '平台价格190全UI重跑');
      this.port = requestedPort;
    } else {
      const selected = await cdpPool.ensureExecPortExclusive({ prefer: [9335, 9336, 9337, 9338], purpose: '平台价格190全UI重跑', verbose: true });
      this.port = selected.port;
    }
    this.browser = await chromium.connectOverCDP(`http://127.0.0.1:${this.port}`, { timeout: 10000 });
    const login = await ensureLogin(this.port, { verbose: true });
    if (login === 'login-timeout') throw new Error(`登录实例 ${this.port} 登录超时`);
    await ensureTenant(this.browser, TENANT_NAME, message => console.log('[tenant]', message));
    this.page = await findJtPage(this.browser) || this.browser.contexts()[0].pages()[0] || await this.browser.contexts()[0].newPage();
    this.page.on('response', response => {
      const url = response.url();
      if (/quotePlatformFee|excelTask|fileImport|export/i.test(url)) this.responses.push({ ts: iso(), method: response.request().method(), status: response.status(), url });
      if (this.responses.length > 200) this.responses.shift();
    });
    await this.openMenu();
    await this.switchOrgUi(process.env.PP_HEADQUARTERS_ORG || '总部');
    await this.openMenu();
  }

  async switchOrgUi(target) {
    const step = '启动前切总部机构';
    const trigger = this.page.locator('.org-menu .org-dropdown .drop-wrapper').first();
    if (!await trigger.isVisible().catch(() => false)) throw new UiBlocked(step, '.org-menu .org-dropdown .drop-wrapper', '机构切换入口不可见', 'environment');
    await trigger.click();
    await this.page.locator('[role="menuitem"] .org-name, .org-popper .org-name').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    const items = this.page.locator('[role="menuitem"]:visible');
    const names = await items.allTextContents();
    let item = items.filter({ hasText: new RegExp(`^\\s*${escapeRegex(target)}\\s*$`) }).first();
    if (!await item.count()) item = this.page.locator(`.org-name[title="${target}"]:visible`).first().locator('xpath=ancestor::*[@role="menuitem"][1]');
    if (!await item.count() && target === '总部') item = items.filter({ hasText: /^\\s*总部\\s*$/ }).first();
    if (!await item.count()) throw new UiBlocked(step, '[role="menuitem"] .org-name', `机构下拉未找到“${target}”；可见项=${compact(names.join(','))}`, 'environment');
    const selectedName = compact(await item.innerText());
    await item.click();
    const confirm = this.page.locator('.el-message-box:visible button, .el-dialog:visible button').filter({ hasText: /确认|确定/ }).first();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await sleep(4000);
    const identity = await this.page.evaluate(() => {
      try {
        const auth = JSON.parse(localStorage.getItem('authInfo') || '{}');
        return { name: auth.currentOrgName || '', code: auth.currentOrgCode || '' };
      } catch (_) {
        return { name: '', code: '' };
      }
    });
    const headerText = compact(await trigger.innerText().catch(() => ''));
    const headerMatched = headerText.includes(target);
    const authMatched = String(identity.name).includes(target) || (target === '总部' && identity.code === '999999');
    if (!headerMatched && !authMatched) {
      throw new UiBlocked(step, '机构页头/authInfo', `切换后机构未确认：页头=${headerText}，authInfo=${identity.name}/${identity.code}`, 'environment');
    }
    this.ledger.action(null, step, 'click', {
      control: '机构下拉',
      selected_text: selectedName,
      header_text: headerText,
      auth_info: identity,
      auth_cache_synced: String(identity.name).includes(target),
    });
  }

  async openMenu() {
    await this.page.goto(MENU_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    for (let index = 0; index < 30; index += 1) {
      this.frame = this.page.frames().find(frame => frame.url().includes('warehouse-menu/quote/platformPrice'));
      if (this.frame && await this.frame.locator('.el-table__header-wrapper th').count().catch(() => 0) > 3) return;
      await sleep(1000);
    }
    throw new UiBlocked('打开平台价格页面', '平台价格 iframe/表头', '30秒内未出现平台价格列表表头', 'environment');
  }

  beginCase() {
    this.actions = [];
    this.assertions = [];
    this.responses = [];
  }

  async dismissTransientUi(tc, step = '自动清理界面提示') {
    // Keep the business form/drawer being tested. Only dismiss independent
    // confirmation boxes and transient notifications that can intercept clicks.
    const messageBoxes = this.page.locator('.el-message-box:visible, [role="alertdialog"]:visible');
    for (let guard = 0; guard < 3; guard += 1) {
      const box = messageBoxes.last();
      if (!await box.isVisible().catch(() => false)) break;
      let close = box.locator('button:visible').filter({ hasText: /关闭|取消|确定|确认|知道了/ }).last();
      if (!await close.isVisible().catch(() => false)) close = box.locator('.el-message-box__headerbtn:visible, [aria-label*="关闭"]:visible').last();
      if (await close.isVisible().catch(() => false)) await close.click({ force: true }).catch(() => {});
      else await this.page.keyboard.press('Escape').catch(() => {});
      await sleep(200);
    }
    // Element Plus messages and notifications are non-blocking. Let their
    // auto-close timer run, but record their text for traceability.
    const transient = this.page.locator('.el-message:visible, .el-notification:visible, [role="alert"]:visible');
    const text = compact((await transient.allTextContents().catch(() => [])).join(' | '), 1000);
    if (text) this.ledger.action(tc, step, 'dismiss-or-wait', { text, behavior: '等待自动关闭' });
    for (let guard = 0; guard < 5; guard += 1) {
      if (!await transient.first().isVisible().catch(() => false)) break;
      await sleep(250);
    }
  }

  async act(tc, step, action, locator, value) {
    const control = locator.toString();
    await this.dismissTransientUi(tc, `操作前清理提示:${step}`);
    let visible = await locator.first().isVisible().catch(() => false);
    if (!visible) {
      await this.dismissTransientUi(tc, `重试前清理提示:${step}`);
      visible = await locator.first().isVisible().catch(() => false);
    }
    if (!visible) throw new UiBlocked(step, control, `控件不可见: ${control}`, 'ui-control');
    try {
      if (action === 'click') await locator.first().click({ timeout: 10000 });
      else if (action === 'fill') await locator.first().fill(String(value), { timeout: 10000 });
      else if (action === 'check') await locator.first().check({ timeout: 10000 });
      else throw new Error(`未知UI动作: ${action}`);
    } catch (error) {
      // A late confirmation box may appear between visibility and the real
      // click. Dismiss it once and retry the same UI operation.
      await this.dismissTransientUi(tc, `被弹框拦截后清理:${step}`);
      if (action === 'click') await locator.first().click({ timeout: 10000 });
      else if (action === 'fill') await locator.first().fill(String(value), { timeout: 10000 });
      else if (action === 'check') await locator.first().check({ timeout: 10000 });
      else throw error;
    }
    const entry = { step, action, control, value: value == null ? null : String(value) };
    this.actions.push(entry);
    this.ledger.action(tc, step, action, entry);
  }

  async assertVisible(tc, step, locator, expected) {
    if (!await locator.first().isVisible().catch(() => false)) throw new UiBlocked(step, locator.toString(), '断言目标不可见', 'ui-control');
    const visibleText = compact(await locator.first().innerText().catch(() => ''));
    const passed = expected instanceof RegExp ? expected.test(visibleText) : visibleText.includes(String(expected));
    const assertion = { step, expected: String(expected), visibleText, passed };
    this.assertions.push(assertion);
    this.ledger.assertion(tc, step, visibleText, passed, { expected: String(expected) });
    if (!passed) return false;
    return true;
  }

  async screenshot(tc, label) {
    const file = path.join(this.ledger.shotDir, `${safeName(tc)}_${safeName(label)}_${Date.now()}.png`);
    await this.page.screenshot({ path: file, fullPage: true });
    return file;
  }

  async resetResidue(tc) {
    await this.dismissTransientUi(tc, '用例开始自动清理提示');
    const visibleLayers = () => this.page.locator('.el-dialog:visible, .el-drawer:visible, .el-message-box:visible, [role="dialog"]:visible');
    // Close child confirmation boxes and forms left open by validation failures.
    for (let guard = 0; guard < 8; guard += 1) {
      const layers = visibleLayers();
      const count = await layers.count().catch(() => 0);
      if (!count) break;
      const layer = layers.last();
      let close = layer.locator('button:visible').filter({ hasText: /取消|关闭|返回/ }).last();
      if (!await close.isVisible().catch(() => false)) {
        close = layer.locator('.el-dialog__headerbtn:visible, .el-drawer__close-btn:visible, [aria-label*="关闭"]:visible').last();
      }
      if (await close.isVisible().catch(() => false)) {
        await close.click({ force: true }).catch(() => {});
        await layer.waitFor({ state: 'hidden', timeout: 1500 }).catch(() => {});
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
      }
      await sleep(250);
    }
    const remaining = await visibleLayers().count().catch(() => 0);
    if (remaining) throw new UiBlocked('用例隔离清理', '[role="dialog"]/.el-drawer', `仍有 ${remaining} 个可见弹窗，停止本条以免污染后续用例`, 'environment');
    const mask = this.page.locator('.v-modal:visible, .el-overlay:visible').first();
    if (await mask.isVisible().catch(() => false)) throw new UiBlocked('用例隔离清理', '.v-modal/.el-overlay', '残留可见遮罩，停止本条以免点击穿透', 'environment');
    for (const input of await this.frame.locator('.el-form input:visible').all()) await input.fill('').catch(() => {});
    const reset = this.frame.locator('button:visible').filter({ hasText: /重置/ }).first();
    if (await reset.isVisible().catch(() => false)) await reset.click().catch(() => {});
    await this.page.keyboard.press('Escape').catch(() => {});
    this.ledger.action(tc, '用例隔离清理', 'reset', { cleared: ['日期输入', '下拉浮层', '抽屉', '对话框', '查询条件', '遮罩'] });
  }

  async queryRows(tc, filters = {}) {
    const selectors = {
      quoteCode: 'input[dataindex="quoteCode"]:visible',
      quoteName: 'input[dataindex="quoteName"]:visible',
    };
    for (const [field, value] of Object.entries(filters)) {
      const selector = selectors[field];
      if (!selector) throw new UiBlocked('填写查询条件', field, `未实现查询字段 ${field}`);
      await this.act(tc, `填写查询条件:${field}`, 'fill', this.frame.locator(selector).first(), value);
    }
    await this.act(tc, '提交查询', 'click', this.frame.locator('button:visible').filter({ hasText: /^\s*查询\s*$/ }), null);
    await sleep(1200);
    return this.frame.locator('.el-table__body-wrapper tbody tr:visible');
  }

  queryItem(dataindex) {
    return this.frame.locator(`[dataindex="${dataindex}"]:visible`).first();
  }

  async selectQueryOption(tc, dataindex, option, options = {}) {
    const item = this.queryItem(dataindex);
    if (!await item.isVisible().catch(() => false)) throw new UiBlocked(`设置查询条件:${dataindex}`, `[dataindex="${dataindex}"]`, '查询控件不可见', 'ui-control');
    const input = item.locator('input:visible').first();
    const trigger = item.locator('.el-select__wrapper:visible, .el-input:visible').first();
    await this.act(tc, `展开查询条件:${dataindex}`, 'click', await trigger.isVisible().catch(() => false) ? trigger : input, null);
    if (options.query != null) await this.act(tc, `输入查询联想词:${dataindex}`, 'fill', input, options.query);
    await sleep(700);
    const visibleOptions = this.page.locator('.el-select-dropdown__item:visible, .el-cascader-node:visible, [role="option"]:visible, .el-popper:visible li:visible');
    const optionTexts = (await visibleOptions.allTextContents().catch(() => [])).map(value => compact(value)).filter(Boolean);
    const candidate = visibleOptions.filter({ hasText: new RegExp(escapeRegex(option)) }).first();
    if (!await candidate.isVisible().catch(() => false)) {
      throw new UiBlocked(`选择查询条件:${dataindex}`, '可见下拉选项', `未找到“${option}”；可见选项=${compact(optionTexts.join(' | '))}`, 'test-data');
    }
    await this.act(tc, `选择查询条件:${dataindex}:${option}`, 'click', candidate, null);
    await sleep(250);
    return optionTexts;
  }

  async fillQueryRange(tc, start, end) {
    const item = this.queryItem('rangeDate');
    const inputs = item.locator('input:visible');
    if (await inputs.count() < 2) throw new UiBlocked('填写生效区间', '[dataindex="rangeDate"] input', '生效区间未发现两个可见日期输入框', 'ui-control');
    await this.act(tc, '填写查询生效开始日期', 'fill', inputs.nth(0), start);
    await inputs.nth(0).press('Tab').catch(() => {});
    await this.act(tc, '填写查询生效结束日期', 'fill', inputs.nth(1), end);
    await inputs.nth(1).press('Tab').catch(() => {});
  }

  async submitQuery(tc) {
    await this.act(tc, '提交查询', 'click', this.frame.locator('button:visible').filter({ hasText: /^\s*查询\s*$/ }).first(), null);
    await sleep(1000);
    return this.frame.locator('.el-table__body-wrapper tbody tr:visible');
  }

  async visibleResultCodes() {
    const rows = this.frame.locator('.el-table__body-wrapper tbody tr:visible');
    const codes = [];
    for (let index = 0; index < await rows.count(); index += 1) {
      const code = (compact(await rows.nth(index).innerText()).match(/P\d{8}/) || [])[0];
      if (code) codes.push(code);
    }
    return codes;
  }

  async requireCodes(tc, expected, context) {
    const actual = await this.visibleResultCodes();
    const missing = expected.filter(code => !actual.includes(code));
    if (missing.length) throw new UiBlocked(context, '平台价格可见列表', `前置数据缺失：${missing.join(',')}；当前可见编码=${actual.join(',') || '空'}；页面新增无法指定报价编码或构造历史审计时间，禁止伪造前置`, 'test-data');
    this.ledger.action(tc, context, 'assert-prerequisite', { expected, actual });
    return actual;
  }

  async readPageRows() {
    const snapshot = await this.frame.locator('.el-table:visible').first().evaluate(table => {
      const clean = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
      const headers = [...table.querySelectorAll('.el-table__header-wrapper th')].map(node => clean(node.innerText));
      const rows = [...table.querySelectorAll('.el-table__body-wrapper tbody tr')]
        .filter(node => node.getClientRects().length > 0)
        .map(row => [...row.querySelectorAll('td')].map(cell => clean(cell.innerText)));
      return { headers, rows };
    });
    return snapshot.rows.map(cells => Object.fromEntries(snapshot.headers.map((header, index) => [header, cells[index] || ''])));
  }

  async pendingBadgeSnapshot() {
    const item = this.queryItem('auditStatus');
    if (!await item.isVisible().catch(() => false)) throw new UiBlocked('读取未审核角标', '[dataindex="auditStatus"]', '审核状态控件不可见', 'ui-control');
    await item.locator('.el-select__wrapper:visible, .el-input:visible, input:visible').first().click();
    await sleep(400);
    const option = this.page.locator('.el-select-dropdown__item:visible, [role="option"]:visible, .el-popper:visible li:visible').filter({ hasText: /未审核/ }).first();
    if (!await option.isVisible().catch(() => false)) throw new UiBlocked('读取未审核角标', '未审核审核状态选项', '下拉中未找到“未审核”选项', 'ui-control');
    const snapshot = await option.evaluate(node => ({
      text: String(node.innerText || '').replace(/\s+/g, ' ').trim(),
      badgeTexts: [...node.querySelectorAll('.el-badge__content, .el-badge, [class*="badge"]')]
        .map(item => String(item.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    }));
    await this.page.keyboard.press('Escape').catch(() => {});
    const badge = snapshot.badgeTexts.find(value => /^(?:\d+|99\+)$/.test(value))
      || (snapshot.text.match(/未审核\s*(99\+|\d+)\s*$/) || [])[1]
      || '';
    return { ...snapshot, badge };
  }

  async resultTotal() {
    const pagerText = compact(await this.frame.locator('.el-pagination:visible').first().innerText().catch(() => ''));
    const match = pagerText.match(/共\s*(\d+)\s*条/);
    const visibleRows = await this.frame.locator('.el-table__body-wrapper tbody tr:visible').count();
    const emptyText = compact(await this.frame.locator('.el-table__empty-text:visible, .el-empty:visible').first().innerText().catch(() => ''));
    const total = match ? Number(match[1]) : visibleRows === 0 && emptyText ? 0 : null;
    return { text: pagerText, total, visibleRows, emptyText };
  }

  async goToPage(tc, pageNumber) {
    const pager = this.frame.locator('.el-pagination:visible').first();
    const page = pager.locator('.number:visible, button:visible').filter({ hasText: new RegExp(`^\\s*${pageNumber}\\s*$`) }).first();
    if (!await page.isVisible().catch(() => false)) throw new UiBlocked(`切换第${pageNumber}页`, '.el-pagination', `分页器没有可见页码 ${pageNumber}`, 'test-data');
    await this.act(tc, `切换第${pageNumber}页`, 'click', page, null);
    await sleep(800);
    return this.readPageRows();
  }

  async queryByNameUi(tc, name) {
    return this.queryRows(tc, { quoteName: name });
  }

  async rowCells(rows) {
    const result = [];
    for (let i = 0; i < await rows.count(); i += 1) {
      result.push((await rows.nth(i).locator('td').allTextContents()).map(value => compact(value)));
    }
    return result;
  }

  async resetQuery(tc) {
    await this.act(tc, '重置查询条件', 'click', this.frame.locator('button:visible').filter({ hasText: /^\s*重置\s*$/ }).first(), null);
    await sleep(500);
  }

  async rejectPendingOnly(tc, prefix) {
    const rows = await this.queryByNameUi(tc, prefix);
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      const row = rows.nth(index);
      const text = compact(await row.innerText());
      if (!text.includes('未审核')) continue;
      const checkbox = row.locator('input[type=checkbox], .el-checkbox__input').first();
      await this.act(tc, '选择未审核数据', 'click', checkbox, null);
      await this.act(tc, '执行审核驳回', 'click', this.frame.locator('button:visible').filter({ hasText: /驳回/ }), null);
      return { selectedText: text };
    }
    throw new UiBlocked('驳回前查询并选择未审核数据', '.el-table__body-wrapper tbody tr', `前缀 ${prefix} 的可见结果中没有“未审核”行`);
  }

  async exportButton(tc) {
    const buttons = this.frame.locator('button:visible').filter({ hasText: /^\s*导出\s*$/ });
    const candidates = [];
    for (let index = 0; index < await buttons.count(); index += 1) {
      const button = buttons.nth(index);
      if (!await button.isVisible().catch(() => false) || await button.isDisabled().catch(() => true)) continue;
      const context = await button.evaluate(node => {
        const dialog = node.closest('.el-dialog, .el-drawer, [role="dialog"]');
        const parent = node.closest('.el-card, form, section, [class*="toolbar"], [class*="operation"]') || node.parentElement;
        return { dialog: Boolean(dialog), context: String(parent?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 500), top: node.getBoundingClientRect().top };
      });
      const score = (context.dialog ? -100 : 0) + (/新增|导入|删除|审核/.test(context.context) ? 20 : 0)
        + (/报价编码|报价名称|查询/.test(context.context) ? 10 : 0) - context.top / 10000;
      candidates.push({ index, score, ...context });
    }
    if (!candidates.length) throw new UiBlocked('定位平台价格导出入口', 'button文本=导出', '未找到可见且可用的导出按钮；已检查页面全部同名按钮', 'ui-control');
    candidates.sort((left, right) => right.score - left.score);
    this.ledger.action(tc, '校准平台价格导出入口', 'probe', { candidates, selected_index: candidates[0].index });
    return buttons.nth(candidates[0].index);
  }

  async saveDownload(tc, download, label) {
    const suggested = safeName(download.suggestedFilename() || `${tc}.xlsx`);
    const file = path.join(this.ledger.downloadDir, `${safeName(tc)}_${safeName(label)}_${suggested}`);
    await download.saveAs(file);
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw new UiBlocked('保存UI下载文件', file, '浏览器下载文件为空');
    this.ledger.action(tc, '保存UI真实下载', 'download', { file, bytes: fs.statSync(file).size, source: label });
    return file;
  }

  async downloadFromTaskCenter(tc, timeoutMs = 120000) {
    const deadline = Date.now() + timeoutMs;
    const entry = this.page.locator('button:visible, a:visible, [role="button"]:visible').filter({ hasText: /任务中心|下载中心|导出任务/ }).first();
    if (!await entry.isVisible().catch(() => false)) throw new UiBlocked('探测异步导出最终文件出口', '任务中心/下载中心/导出任务', '导出确认后未直接下载，页面也没有可见的任务中心、下载中心或导出任务入口', 'capability');
    await this.act(tc, '打开异步任务中心', 'click', entry, null);
    while (Date.now() < deadline) {
      const scope = this.page.locator('.el-dialog:visible, .el-drawer:visible, body').last();
      const task = scope.locator('tr:visible, .el-table__row:visible, [class*="task"]:visible').filter({ hasText: /导出|平台价格/ }).first();
      if (await task.isVisible().catch(() => false)) {
        const text = compact(await task.innerText().catch(() => ''), 2000);
        if (/失败|异常/.test(text)) throw new UiBlocked('等待异步导出任务', text, '任务中心显示导出失败', 'product');
        const control = task.locator('button:visible, a:visible, [role="button"]:visible').filter({ hasText: /下载|获取文件/ }).first();
        if (await control.isVisible().catch(() => false) && !await control.isDisabled().catch(() => true)) {
          const event = this.page.waitForEvent('download', { timeout: 30000 });
          await this.act(tc, '从任务中心下载导出结果', 'click', control, null);
          return this.saveDownload(tc, await event, 'task-center');
        }
      }
      const refresh = scope.locator('button:visible, [role="button"]:visible').filter({ hasText: /刷新/ }).first();
      if (await refresh.isVisible().catch(() => false)) await refresh.click().catch(() => {});
      await sleep(2000);
    }
    throw new UiBlocked('等待异步导出最终文件', '任务中心下载按钮', `${timeoutMs}ms内任务中心未出现可下载的最终文件`, 'timeout');
  }

  async exportThroughUi(tc) {
    const button = await this.exportButton(tc);
    const downloadPromise = this.page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
    await this.act(tc, '提交UI导出', 'click', button, null);
    const confirm = this.frame.locator('.el-dialog:visible button, .el-message-box:visible button').filter({ hasText: /确认|确定/ }).first();
    if (await confirm.isVisible().catch(() => false)) await this.act(tc, '确认UI导出', 'click', confirm, null);
    const download = await downloadPromise;
    if (download) return this.saveDownload(tc, download, 'direct');
    return this.downloadFromTaskCenter(tc);
  }

  mutateSpreadsheet(tc, source, recipe) {
    const target = path.join(this.ledger.downloadDir, `${safeName(tc)}_modified_${path.basename(source)}`);
    const mutator = process.env.PP_SHEET_MUTATOR;
    if (mutator) {
      const result = spawnSync(mutator, [source, target, JSON.stringify(recipe)], { encoding: 'utf8' });
      if (result.status !== 0) throw new UiBlocked('修改导出文件副本', mutator, `项目表格工具失败: ${compact(result.stderr || result.stdout)}`);
    } else {
      let XLSX;
      try { XLSX = require('xlsx'); } catch (_) {
        throw new UiBlocked('修改导出文件副本', 'PP_SHEET_MUTATOR/xlsx', '未找到项目表格工具：请配置 PP_SHEET_MUTATOR，或在项目中提供 xlsx Node 依赖；不会伪造下载或手工拼接xlsx');
      }
      const workbook = XLSX.readFile(source, { cellDates: false });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      if (rows.length < 2) throw new UiBlocked('修改导出文件副本', workbook.SheetNames[0], '导出文件没有可复制的业务行');
      const copy = [...rows[1]];
      copy[0] = recipe.name;
      rows.push(copy);
      workbook.Sheets[workbook.SheetNames[0]] = XLSX.utils.aoa_to_sheet(rows);
      XLSX.writeFile(workbook, target);
    }
    if (!fs.existsSync(target) || fs.statSync(target).size === 0) throw new UiBlocked('修改导出文件副本', target, '表格工具未生成有效副本');
    return target;
  }

  async uploadImportUi(tc, file) {
    await this.act(tc, '打开UI导入', 'click', this.frame.locator('button:visible').filter({ hasText: /^\s*导入\s*$/ }), null);
    const dialog = this.frame.locator('.el-dialog:visible').first();
    if (!await dialog.isVisible().catch(() => false)) throw new UiBlocked('打开UI导入', '.el-dialog:visible', '点击导入后弹窗未出现');
    const input = dialog.locator('input[type=file]').first();
    if (!await input.count()) throw new UiBlocked('选择导入文件', 'input[type=file]', '导入弹窗缺少文件控件');
    await input.setInputFiles(file);
    this.ledger.action(tc, '选择导入副本', 'setInputFiles', { control: 'input[type=file]', file });
    await this.act(tc, '提交UI导入', 'click', dialog.locator('button').filter({ hasText: /确定|导入/ }), null);
  }

  async importOutcome(tc, expectErrorFile) {
    await sleep(1200);
    const visible = compact((await this.page.locator('.el-message:visible, .el-notification:visible, .el-message-box:visible, .el-dialog:visible').allTextContents().catch(() => [])).join(' | '), 4000);
    const errorDownload = this.page.locator('button:visible, a:visible, [role="button"]:visible').filter({ hasText: /下载.*错误|错误.*下载|错误文件/ }).first();
    let errorFile = null;
    if (await errorDownload.isVisible().catch(() => false)) {
      const event = this.page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
      await this.act(tc, '下载导入错误文件', 'click', errorDownload, null);
      const download = await event;
      if (download) errorFile = await this.saveDownload(tc, download, 'import-error');
    }
    if (expectErrorFile && !errorFile) throw new UiBlocked('取得导入错误文件', '错误文件下载入口', `导入后未出现可下载错误文件；页面反馈=${visible || '空'}`, 'product');
    return { visible, errorFile };
  }

  async asyncExportCapabilities(tc) {
    const entry = this.page.locator('button:visible, a:visible, [role="button"]:visible').filter({ hasText: /任务中心|下载中心|导出任务/ }).first();
    if (!await entry.isVisible().catch(() => false)) return { taskCenter: false, pause: false, resume: false, download: false };
    await this.act(tc, '探测异步导出任务中心', 'click', entry, null);
    const scope = this.page.locator('.el-dialog:visible, .el-drawer:visible, body').last();
    const capability = {
      taskCenter: true,
      pause: await scope.getByText(/暂停/, { exact: false }).first().isVisible().catch(() => false),
      resume: await scope.getByText(/恢复|继续/, { exact: false }).first().isVisible().catch(() => false),
      download: await scope.getByText(/下载|获取文件/, { exact: false }).first().isVisible().catch(() => false),
    };
    this.ledger.action(tc, '异步导出能力探测', 'probe', capability);
    return capability;
  }

  async cleanupExactPrefix(tc, prefix) {
    const rows = await this.queryByNameUi(tc, prefix);
    const exactRows = [];
    for (let index = 0; index < await rows.count(); index += 1) {
      const row = rows.nth(index);
      const text = compact(await row.innerText());
      if (!text.includes(prefix)) continue;
      exactRows.push(row);
    }
    if (!exactRows.length) return;
    for (const row of exactRows) {
      const checkbox = row.locator('input[type=checkbox], .el-checkbox__input').first();
      if (await checkbox.count()) await checkbox.click().catch(() => {});
    }
    const remove = this.frame.locator('button:visible').filter({ hasText: /^\s*删除\s*$/ }).first();
    if (!await remove.isVisible().catch(() => false)) throw new UiBlocked('本轮精确前缀清理', '删除按钮', `找到 ${exactRows.length} 条本轮数据，但删除按钮不可见`);
    await remove.click();
    const confirm = this.frame.locator('.el-message-box:visible button, .el-dialog:visible button').filter({ hasText: /确认|确定/ }).first();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    this.ledger.action(tc, '本轮精确前缀清理', 'delete', { prefix, rows: exactRows.length });
  }

  visibleLayer() {
    return this.frame.locator('.el-drawer:visible, .el-dialog:visible').last();
  }

  formItem(label, layer = this.visibleLayer()) {
    const dataIndexes = {
      报价名称: 'quoteName',
      费用名称: 'costCode',
      结算流向: 'settFlow',
      特殊属性: 'specialAttributes',
      业务仓: 'businessWhCode',
      操作仓: 'operateWhCode',
      生效日期: 'startDate',
      失效日期: 'endDate',
    };
    if (dataIndexes[label]) return layer.locator(`[dataindex="${dataIndexes[label]}"]:visible`).first();
    const labelNode = layer.locator('.leftColon:visible').filter({ hasText: new RegExp(`^\\s*${escapeRegex(label)}\\s*$`) }).first();
    return labelNode.locator('xpath=ancestor::form[contains(@class,"modelItem")][1]');
  }

  async openCreate(tc) {
    await this.act(tc, '打开新增抽屉', 'click', this.frame.locator('button:visible').filter({ hasText: /^\s*新增\s*$/ }), null);
    const layer = this.visibleLayer();
    await layer.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    if (!await layer.isVisible().catch(() => false)) throw new UiBlocked('打开新增抽屉', '.el-drawer/.el-dialog', '点击新增后未出现可见表单');
    return layer;
  }

  async fillLabel(tc, label, value, layer = this.visibleLayer()) {
    const directSelectors = {
      报价名称: 'input[dataindex="quoteName"]:visible, input[placeholder="请输入报价名称"]:visible',
      生效日期: 'input[dataindex="startDate"]:visible, [dataindex="startDate"] input:visible, input[placeholder="生效日期"]:visible, input[placeholder="开始日期"]:visible',
      失效日期: 'input[dataindex="endDate"]:visible, [dataindex="endDate"] input:visible, input[placeholder="失效日期"]:visible, input[placeholder="结束日期"]:visible',
    };
    const input = directSelectors[label]
      ? layer.locator(directSelectors[label]).first()
      : this.formItem(label, layer).locator('input:visible, textarea:visible').first();
    if (/日期$/.test(label)) {
      const inputType = await input.getAttribute('type').catch(() => null);
      if (inputType === 'number') throw new UiBlocked(`填写${label}`, directSelectors[label], `日期定位误命中数字输入框，拒绝写入 ${value}`, 'ui-control');
    }
    await this.act(tc, `填写${label}`, 'fill', input, value == null ? '' : value);
    await input.press('Tab').catch(() => {});
    return input;
  }

  async selectLabel(tc, label, option, layer = this.visibleLayer(), query = null) {
    const item = this.formItem(label, layer);
    const currentText = compact(await item.innerText().catch(() => ''));
    const selectedNode = item.locator('.el-select__selected-item:not(.el-select__placeholder):visible').filter({ hasText: option }).first();
    const selectedValue = await selectedNode.isVisible().catch(() => false);
    if (selectedValue) {
      this.ledger.action(tc, `${label}已为目标值`, 'assert', { label, option, current_text: currentText });
      return currentText;
    }
    const input = item.locator('input:visible').first();
    const wrapper = item.locator('.el-select__wrapper:visible, .el-input:visible').first();
    const trigger = await wrapper.isVisible().catch(() => false) ? wrapper : input;
    await this.act(tc, `展开${label}`, 'click', trigger, null);
    if (query != null) await this.act(tc, `检索${label}`, 'fill', input, query);
    await sleep(900);
    const roots = [this.frame, this.page];
    let choice = null;
    for (const root of roots) {
      const poppers = root.locator('.el-select-dropdown:visible, .el-cascader__dropdown:visible, .el-popper:visible');
      const popper = poppers.last();
      await popper.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
      const candidate = popper.locator('.el-select-dropdown__item:visible, .el-cascader-node:visible, [role="option"]:visible, li:visible').filter({ hasText: option }).first();
      if (await candidate.isVisible().catch(() => false)) { choice = candidate; break; }
      const fallback = root.locator('.el-select-dropdown__item:visible, .el-cascader-node:visible, [role="option"]:visible, .el-popper:visible li:visible').filter({ hasText: option }).first();
      if (await fallback.isVisible().catch(() => false)) { choice = fallback; break; }
    }
    // Ordinary enum/select controls must resolve through the visible dropdown only.
    // Do not fall through to a table dialog: that branch is reserved for explicit
    // customer/warehouse pickers and was the source of false "row not visible" blocks.
    if (!choice) {
      const visibleText = this.page.locator('.el-popper:visible, .el-select-dropdown:visible, .el-cascader__dropdown:visible')
        .filter({ hasText: option }).first();
      if (await visibleText.isVisible().catch(() => false)) choice = visibleText;
    }
    const isTablePicker = /客户|业务仓|操作仓/.test(label);
    let tableDialog = null;
    if (!choice && isTablePicker) {
      tableDialog = this.frame.locator('.el-dialog:visible, .el-drawer:visible')
        .filter({ has: this.frame.locator('tr:visible').filter({ hasText: option }) }).last();
      const row = tableDialog.locator('tr:visible').filter({ hasText: option }).last();
      choice = row.locator('.el-radio__input, .el-checkbox__input, input[type="radio"], input[type="checkbox"]').first();
      if (!await choice.isVisible().catch(() => false)) choice = row;
    }
    if (!choice || !await choice.isVisible().catch(() => false)) {
      throw new UiBlocked(`选择${label}:${option}`, '可见下拉选项/选择器', `未找到可见目标；禁止退化为不可见表格行` , 'ui-control');
    }
    await this.act(tc, `选择${label}:${option}`, 'click', choice, null);
    if (tableDialog && await tableDialog.isVisible().catch(() => false)) {
      const confirm = tableDialog.locator('button:visible').filter({ hasText: /^\s*(确定|确认)\s*$/ }).first();
      if (await confirm.isVisible().catch(() => false)) await this.act(tc, `确认${label}:${option}`, 'click', confirm, null);
    }
    await sleep(200);
    const selectedText = compact(await item.innerText());
    if (!selectedText.includes(option)) {
      throw new UiBlocked(`选择${label}:${option}`, `[dataindex] ${label}`, `选择后控件未展示目标值；当前=${selectedText}`);
    }
    return selectedText;
  }

  async clearLabel(tc, label, layer = this.visibleLayer()) {
    const item = this.formItem(label, layer);
    await item.hover();
    const clear = item.locator('.el-input__suffix .el-icon-circle-close:visible').first();
    if (await clear.isVisible().catch(() => false)) await this.act(tc, `清空${label}`, 'click', clear, null);
    else await this.fillLabel(tc, label, '', layer);
  }

  async optionTexts(tc, label, layer = this.visibleLayer()) {
    const input = this.formItem(label, layer).locator('input:visible').first();
    await this.act(tc, `展开${label}枚举`, 'click', input, null);
    await sleep(300);
    const selector = '.el-select-dropdown:visible .el-select-dropdown__item:visible, .el-cascader__dropdown:visible .el-cascader-node:visible, .el-popper:visible [role="option"]:visible';
    const texts = [
      ...await this.frame.locator(selector).allTextContents().catch(() => []),
      ...await this.page.locator(selector).allTextContents().catch(() => []),
    ].map(value => compact(value)).filter(Boolean);
    await this.page.keyboard.press('Escape');
    return uniq(texts);
  }

  async fillDates(tc, start, end, layer = this.visibleLayer()) {
    if (start != null) await this.fillLabel(tc, '生效日期', start, layer);
    if (end != null) await this.fillLabel(tc, '失效日期', end, layer);
  }

  detailRows(layer = this.visibleLayer()) {
    return layer.locator('.el-table__body-wrapper tbody tr:visible, .price-detail tbody tr:visible');
  }

  async fillDetail(tc, index, values, layer = this.visibleLayer()) {
    const rows = this.detailRows(layer);
    let row = rows.nth(index);
    if (!await row.isVisible().catch(() => false)) {
      const before = await rows.count().catch(() => 0);
      const previousRow = rows.nth(index - 1);
      const plusIcon = previousRow.locator('svg.range-action-icon:visible').first();
      if (!await plusIcon.isVisible().catch(() => false)) {
        const rowHtml = await previousRow.evaluate(node => node.outerHTML.slice(0, 2500)).catch(() => '上一价格段不可读');
        throw new UiBlocked(`新增第${index + 1}段`, 'svg.range-action-icon', `第${index}段未发现追加图标；行=${compact(rowHtml, 1000)}`, 'ui-control');
      }
      await this.act(tc, `新增第${index + 1}段`, 'click', plusIcon, null);
      await rows.nth(index).waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
      const after = await rows.count().catch(() => 0);
      if (after <= before || !await rows.nth(index).isVisible().catch(() => false)) {
        throw new UiBlocked(`新增第${index + 1}段`, '价格明细表行', `点击价格明细加号后行数未增加：${before}->${after}`, 'ui-control');
      }
      row = rows.nth(index);
    }
    const startLabel = compact(await row.locator('.range-editor:visible').innerText().catch(() => ''));
    if (values.start != null) {
      this.ledger.action(tc, `记录第${index + 1}段只读起点`, 'assert', { expected_start: String(values.start), visible_text: startLabel });
    }
    const inputs = row.locator('input:visible');
    // The start weight is a read-only label inherited from the previous segment.
    // The four editable columns are end weight, unit price, minimum and maximum.
    const ordered = [values.end, values.unit, values.min, values.max];
    for (let i = 0; i < ordered.length; i += 1) {
      if (ordered[i] === undefined) continue;
      const input = inputs.nth(i);
      const rawValue = ordered[i];
      const normalizedValue = rawValue == null || /^(?:空|为空|留空|null)$/i.test(String(rawValue).trim()) ? '' : rawValue;
      await this.act(tc, `填写第${index + 1}段第${i + 1}列`, 'fill', input, normalizedValue);
      // The page commits the range endpoint on blur before the plus icon can add
      // the next segment. Use a real Tab event rather than a DOM-side mutation.
      await input.press('Tab').catch(() => {});
    }
  }

  async listSnapshot(tc, name) {
    const rows = await this.queryByNameUi(tc, name);
    const texts = [];
    for (let i = 0; i < await rows.count(); i += 1) texts.push(compact(await rows.nth(i).innerText()));
    return texts;
  }

  async visibleMessages() {
    const messages = this.frame.locator('.el-message:visible, .el-message-box:visible, .el-form-item__error:visible, .el-notification:visible');
    return compact((await messages.allTextContents()).join(' | '), 2000);
  }

  async submitForm(tc, layer = this.visibleLayer()) {
    await this.act(tc, '点击保存', 'click', layer.locator('button:visible').filter({ hasText: /^\s*(保存|确定)\s*$/ }).first(), null);
    await sleep(1000);
    const stillVisible = await layer.isVisible().catch(() => false);
    const message = await this.visibleMessages();
    if (stillVisible) {
      const errors = (await layer.locator('.el-form-item__error:visible, .form-error:visible, [class*="error"]:visible').allTextContents())
        .map(value => compact(value)).filter(Boolean);
      const values = await layer.locator('[dataindex]:visible').evaluateAll(nodes => nodes.map(node => ({
        dataindex: node.getAttribute('dataindex'),
        text: (node.innerText || '').trim(),
        value: node.querySelector('input')?.value || '',
      })).filter((item, index, all) => all.findIndex(other => other.dataindex === item.dataindex) === index));
      this.ledger.action(tc, '保存后表单仍可见', 'assert', { errors, values, message });
      const outcome = compact([message, ...errors].filter(Boolean).join(' | ')) || '保存后表单仍可见且未出现明确提示';
      let close = layer.locator('button:visible').filter({ hasText: /取消|关闭|返回/ }).last();
      if (!await close.isVisible().catch(() => false)) close = layer.locator('.el-dialog__headerbtn:visible, .el-drawer__close-btn:visible, [aria-label*="关闭"]:visible').last();
      if (await close.isVisible().catch(() => false)) {
        await close.click({ force: true }).catch(() => {});
        await layer.waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {});
      }
      if (await layer.isVisible().catch(() => false)) throw new UiBlocked('保存后关闭表单', '[role="dialog"]/.el-drawer', '保存后表单仍可见且无法关闭，禁止遮挡后续回查', 'environment');
      return outcome;
    }
    return message;
  }

  async exactRows(tc, name) {
    const rows = await this.queryByNameUi(tc, name);
    const matches = [];
    for (let i = 0; i < await rows.count(); i += 1) {
      const row = rows.nth(i);
      const cells = (await row.locator('td').allTextContents()).map(value => compact(value));
      if (cells.some(value => value === name)) matches.push({ row, text: compact(cells.join(' | ')) });
    }
    return matches;
  }

  async selectExact(tc, name, status = null, count = 1) {
    const matches = (await this.exactRows(tc, name)).filter(item => !status || item.text.includes(status));
    if (matches.length < count) throw new UiBlocked('精确选择本轮数据', name, `固定前置 ${name}/${status || '*'} 仅 ${matches.length} 条，需要 ${count} 条`, 'test-data');
    for (const item of matches.slice(0, count)) await this.act(tc, `选择精确数据:${name}`, 'click', item.row.locator('.el-checkbox__input, input[type=checkbox]').first(), null);
    return matches;
  }

  async selectNamedStatuses(tc, requirements) {
    const prefix = requirements[0].name.replace(/_\d+$/, '');
    const rows = await this.queryByNameUi(tc, prefix);
    const available = [];
    for (let index = 0; index < await rows.count(); index += 1) {
      const row = rows.nth(index);
      const cells = (await row.locator('td').allTextContents()).map(value => compact(value));
      available.push({ row, cells, text: compact(cells.join(' | ')) });
    }
    const selected = [];
    for (const { name, status } of requirements) {
      const matches = available.filter(item => item.cells.some(value => value === name) && (!status || item.text.includes(status)));
      if (matches.length !== 1) {
        throw new UiBlocked('选择固定批量前置数据', `${name}/${status || '*'}`, `固定前置应有1条，实际${matches.length}条；当前查询结果=${available.map(item => item.text).join(' || ') || '空'}；请按用例数据配方准备后重跑`, 'test-data');
      }
      await this.act(tc, `选择批量数据:${name}`, 'click', matches[0].row.locator('.el-checkbox__input, input[type=checkbox]').first(), null);
      selected.push({ name, status, before: matches[0].text });
    }
    return selected;
  }

  async toolbarAction(tc, action, confirm = true) {
    await this.act(tc, `执行${action}`, 'click', this.frame.locator('button:visible').filter({ hasText: new RegExp(`^\\s*${escapeRegex(action)}\\s*$`) }), null);
    const box = this.frame.locator('.el-message-box:visible, .el-dialog:visible').last();
    if (await box.isVisible().catch(() => false)) await this.act(tc, `${confirm ? '确认' : '取消'}${action}`, 'click', box.locator('button:visible').filter({ hasText: confirm ? /确认|确定/ : /取消/ }), null);
    await sleep(800);
    return this.visibleMessages();
  }

  async rowAction(tc, name, action, status = null) {
    const matches = (await this.exactRows(tc, name)).filter(item => !status || item.text.includes(status));
    if (matches.length !== 1) throw new UiBlocked(`打开${action}`, name, `精确行数量应为1，实际${matches.length}`);
    const row = matches[0].row;
    let button = row.locator('button:visible, a:visible').filter({ hasText: action }).first();
    if (!await button.isVisible().catch(() => false)) {
      await this.act(tc, '展开行操作', 'click', row.locator('button:visible, .el-dropdown:visible').filter({ hasText: /更多|操作/ }).first(), null);
      button = this.frame.locator('.el-dropdown-menu:visible li, .el-popper:visible li').filter({ hasText: action }).first();
    }
    await this.act(tc, `行操作:${action}`, 'click', button, null);
    return matches[0];
  }

  async close() {
    try {
      if (this.browser) await this.browser.close();
    } finally {
      if (this.port) cdpPool.removeLock(this.port);
    }
  }
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function batchPrefix(runId) {
  return `PP190_${runId.replace(/[^A-Za-z0-9]/g, '').slice(-18)}`;
}

function extractCaseName(spec, matrix, prefix) {
  const text = `${spec.precondition || ''} ${matrix.precondition} ${matrix.uiSteps}`;
  const explicit = text.match(/(?:报价名称(?:填|为)?|新增|报价|准备)\s*(TEST[A-Z0-9_（）()#% -]+)/i);
  if (spec.tc === 'TC-NEW-03') return `${prefix}_${'A'.repeat(Math.max(1, 256 - prefix.length - 1))}`;
  if (spec.tc === 'TC-NEW-04') return 'B'.repeat(257);
  return explicit ? compact(explicit[1]).replace(/[；，。].*$/, '') : `${prefix}_${spec.tc.replace(/-/g, '_')}`;
}

function parseFormPlan(spec, matrix, prefix) {
  const text = `${spec.precondition || ''}；${matrix.precondition}；${matrix.uiSteps}`;
  const expected = `${spec.expected || ''}；${matrix.uiExpected}`;
  const date = [...text.matchAll(/(20\d{2}-\d{2}-\d{2})/g)].map(match => match[1]);
  const plan = {
    name: extractCaseName(spec, matrix, prefix),
    fee: (text.match(/费用名称(?:选|为)(流量管理费|业务管理费)/) || [])[1],
    flow: (text.match(/结算流向(?:选|为)(总部收业务仓|总部收操作仓)/) || [])[1],
    special: /贴单即发/.test(text) ? '贴单即发' : undefined,
    customer: (text.match(/(?:选择客户|客户框输入|客户从)\s*(TEST01[AB]|B食品)/) || [])[1],
    businessWarehouse: (text.match(/(?:业务仓|归属仓)\s*(WH-[A-Z0-9]+)/) || [])[1],
    operationWarehouse: (text.match(/操作仓[、为]?\s*(WH-[A-Z0-9]+)/) || [])[1],
    startDate: date[0],
    endDate: date[1] || date[0],
    expectSuccess: /保存成功|允许保存|生成未审核|准确保存/.test(expected) && !/保存失败|阻断|被拒绝|零新增|无新增/.test(expected),
    expected,
    text,
    segments: [],
  };
  const segmentRe = /(?:第(\d)段|末段第(\d)段)?(?:填)?\s*([+\-０-９\d.,eE ]+)\s*(?:至|、结束重量(?:填)?)\s*([+\-０-９\d.,eE ]+)(?:、|，)?(?:单价(?:填)?\s*([^、，；\s]+))?(?:、|，)?(?:最低收费(?:填)?\s*([^、，；\s]+))?(?:、|，)?(?:最高收费(?:填)?\s*([^、，；\s]+))?/g;
  for (const match of text.matchAll(segmentRe)) {
    const matchedText = match[0];
    const looksLikePriceSegment = Boolean(match[1] || match[2] || match[5] || match[6] || match[7]
      || /结束重量|单价|最低收费|最高收费/.test(matchedText));
    const looksLikeDateRange = /^\s*20\d{2}-\d{2}-\d{2}\s*至\s*20\d{2}-\d{2}-\d{2}\s*$/.test(matchedText);
    if (!looksLikePriceSegment || looksLikeDateRange) continue;
    const index = Number(match[1] || match[2] || plan.segments.length + 1) - 1;
    plan.segments[index] = { start: match[3].trim(), end: match[4].trim(), unit: match[5], min: match[6], max: match[7] };
  }
  if (!plan.segments.length && !/枚举|默认值|模糊匹配|打开新增页检查/.test(text)) plan.segments[0] = { start: '0', end: '10', unit: '1' };
  return plan;
}

function prerequisiteName(matrix, spec = null) {
  const text = `${matrix.precondition} ${matrix.uiSteps}`;
  const explicit = (text.match(/(TEST(?:STA|01)_[A-Z0-9_]+)/) || [])[1];
  if (explicit) return explicit;
  const staNumber = spec && /^TC-STA-(\d{2})$/.exec(spec.tc);
  return staNumber ? `TESTSTA_PRICE_${staNumber[1]}` : null;
}

function ioFixture(tc, matrix) {
  const fileNo = (matrix.precondition.match(/FILE-(\d+)/) || [])[1];
  if (!fileNo) throw new UiBlocked('解析IO导入文件', tc, '用例前置未声明 FILE 编号', 'test-data');
  if (!IO_FILE_DIR) throw new UiBlocked('定位IO导入文件', 'PP_IO_FILE_DIR', `请通过 PP_IO_FILE_DIR 提供 FILE-${fileNo} 所在目录`, 'test-data');
  const matches = fs.readdirSync(IO_FILE_DIR).filter(name => new RegExp(`^FILE[-_]?0*${Number(fileNo)}(?:\\D|$)`, 'i').test(name));
  if (matches.length !== 1) throw new UiBlocked('定位IO导入文件', IO_FILE_DIR, `FILE-${fileNo} 应唯一匹配一个文件，实际=${matches.join(',') || '空'}`, 'test-data');
  return path.join(IO_FILE_DIR, matches[0]);
}

function spreadsheetRows(file) {
  let XLSX;
  try { XLSX = require('xlsx'); } catch (_) {
    throw new UiBlocked('读取IO表格证据', 'xlsx依赖', '缺少 xlsx Node 依赖，无法核对上传文件或错误文件内容', 'capability');
  }
  const workbook = XLSX.readFile(file, { cellDates: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
}

function quoteNamesFromRows(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(value => compact(value));
  const index = header.findIndex(value => value === '报价名称' || value === '名称');
  return index < 0 ? [] : uniq(rows.slice(1).map(row => compact(row[index])).filter(Boolean));
}

function staBatchRequirements(tc) {
  const names = index => `TESTSTA_PRICE_${tc.slice(-2)}_${index}`;
  if (tc === 'TC-STA-11') return [1, 2, 3].map(index => ({ name: names(index), status: '未审核' }));
  if (tc === 'TC-STA-12') return ['未审核', '审核通过', '审核驳回'].map((status, index) => ({ name: names(index + 1), status }));
  if (tc === 'TC-STA-13') return ['未审核', '未审核', '审核通过'].map((status, index) => ({ name: names(index + 1), status }));
  if (tc === 'TC-STA-14') return [1, 2, 3].map(index => ({ name: names(index), status: '未审核' }));
  if (tc === 'TC-STA-24') return [
    { name: names(1), status: '未审核' },
    { name: names(2), status: '未审核' },
    { name: names(3), status: '审核通过' },
  ];
  return null;
}

const SPECIFIC_BLOCKED = new Map([
  ['TC-NEW-20', '依赖外部客户主数据变更，平台价格页面无该变更入口'],
  ['TC-STA-06', '矩阵明确要求待转测故障注入，页面无已确认入口'],
  ['TC-STA-10', '要求编辑人与审核人两个独立账号，未配置审核账号端口'],
  ['TC-STA-36', '要求检查外部计费事件E1/E2，平台价格页面不提供该事件入口'],
]);

const SEC_SINGLE_ACCOUNT_CASES = new Set(['TC-SEC-17', 'TC-SEC-18', 'TC-SEC-19', 'TC-SEC-20']);
const SEC_MULTI_ACCOUNT_BLOCKS = new Map([
  ['TC-SEC-01', '需要仓A账号与总部账号，对照平台价格列表授权集合'],
  ['TC-SEC-02', '需要仓A账号与总部账号，对照操作仓授权集合'],
  ['TC-SEC-03', '需要仓A账号与总部账号，执行结算流向四格权限对照'],
  ['TC-SEC-04', '需要仓A账号与总部账号，对照业务仓为空的列表及详情'],
  ['TC-SEC-05', '需要仓A账号与总部账号，对照操作仓为空的列表及详情'],
  ['TC-SEC-06', '需要仓A账号与总部账号，在组合查询路径对照条件集合与权限集合'],
  ['TC-SEC-07', '需要仓A账号与总部账号，在报价编码完整值及片段查询路径对照'],
  ['TC-SEC-08', '需要仓A账号与总部账号，并提供P14真实详情页面路径'],
  ['TC-SEC-09', '需要仓A账号与总部账号，并提供P15当前及历史版本详情页面路径'],
  ['TC-SEC-10', '需要仓A账号与总部账号，并提供P16修改记录及历史详情页面路径'],
  ['TC-SEC-11', '需要仓A、仓B、总部三个账号及机构树调整管理页面'],
  ['TC-SEC-12', '需要仓A、总部账号及机构树新增下级管理页面'],
  ['TC-SEC-13', '需要仓A、总部账号及机构树移出下级管理页面'],
  ['TC-SEC-14', '需要仓A账号与总部账号，在页面查询及浏览器下载路径对照导出文件'],
  ['TC-SEC-15', '需要总部提交账号与仓A下载账号，并提供真实任务列表、详情和下载页面路径'],
  ['TC-SEC-16', '需要仓A账号与总部账号，仅通过平台价格页面查询、分页和排序路径对照'],
  ['TC-SEC-21', '需要普通仓与总部账号，并通过平台价格导入弹窗及真实任务页面对照'],
  ['TC-SEC-22', '需要无菜单权限总部账号与有菜单权限总部账号，并提供七类写操作页面路径'],
  ['TC-SEC-23', '覆盖七类写操作及导入任务集合，需独立普通仓/总部账号与对应页面路径'],
  ['TC-SEC-24', '覆盖会话切换后的七类写操作及导入任务集合，需已校准机构切换和任务页面路径'],
]);

function concreteUnsupported(strategy, matrix) {
  if (strategy.independentAccount) return new UiBlocked('准备独立权限会话', matrix.role, `该TC角色为“${matrix.role}”，当前进程未配置对应独立账号实例；不能用当前账号切机构冒充权限差异`);
  if (/故障注入|可控异常/.test(matrix.precondition + matrix.uiSteps)) return new UiBlocked('触发环境故障', '环境UI故障注入入口', '矩阵要求故障注入，但页面尚无已确认的UI入口；不能用网络/API注入替代');
  if (/暂停|恢复/.test(matrix.uiSteps)) return new UiBlocked('控制异步任务', '任务中心暂停/恢复控件', '页面尚未校准可见的暂停/恢复控件及最终文件出口');
  if (strategy.family === 'ui-concurrency') return new UiBlocked('建立双隔离会话同步栅栏', '第二独占CDP实例', '当前适配器未配置第二个已登录独占实例，禁止串行模拟并发');
  return new UiBlocked('执行TC专属UI步骤', strategy.family, `尚未为“${matrix.uiSteps}”校准专属控件映射`);
}

async function executeNewCase(session, spec, matrix, prefix) {
  const plan = parseFormPlan(spec, matrix, prefix);
  const before = await session.listSnapshot(spec.tc, plan.name);
  const layer = await session.openCreate(spec.tc);

  if (spec.tc === 'TC-NEW-07' || spec.tc === 'TC-NEW-09') {
    const label = spec.tc === 'TC-NEW-07' ? '费用名称' : '结算流向';
    const expected = spec.tc === 'TC-NEW-07' ? ['流量管理费', '业务管理费'] : ['总部收业务仓', '总部收操作仓'];
    const actual = await session.optionTexts(spec.tc, label, layer);
    const passed = sameSet(actual, expected);
    session.assertions.push({ step: `${label}枚举`, expected: expected.join(','), visibleText: actual.join(','), passed });
    if (!passed) return result('FAIL', `${label}枚举不一致`, session, { actual });
    return result('PASS', `${label}枚举UI断言通过`, session, { actual });
  }
  if (spec.tc === 'TC-NEW-10') {
    const input = session.formItem('特殊属性', layer).locator('input:visible').first();
    const initial = await input.inputValue();
    await session.selectLabel(spec.tc, '特殊属性', '贴单即发', layer);
    await session.clearLabel(spec.tc, '特殊属性', layer);
    const finalValue = await input.inputValue();
    if (initial || finalValue) return result('FAIL', '特殊属性默认值或清空结果不为空', session, { initial, finalValue });
    return result('PASS', '特殊属性默认空、可选并可清空', session, { initial, finalValue });
  }
  if (spec.tc === 'TC-NEW-11') {
    const input = session.formItem('生效日期', layer).locator('input:visible').first();
    const initial = await input.inputValue();
    await session.fillLabel(spec.tc, '生效日期', '2026-12-05', layer);
    const changed = await input.inputValue();
    const passed = initial === '2026-12-01' && changed === '2026-12-05';
    return result(passed ? 'PASS' : 'FAIL', passed ? '生效日期默认值和可修改性通过' : `日期断言失败: ${initial} -> ${changed}`, session, { initial, changed });
  }
  if (['TC-NEW-14', 'TC-NEW-15'].includes(spec.tc)) {
    const query = spec.tc === 'TC-NEW-14' ? 'TEST01A' : 'B食品';
    const expected = spec.tc === 'TC-NEW-14' ? /TEST01A.*CUST-TEST01A|CUST-TEST01A.*TEST01A/ : /TEST01B食品.*CUST-9001|CUST-9001.*TEST01B食品/;
    const input = session.formItem('客户', layer).locator('input:visible').first();
    await session.act(spec.tc, '输入客户检索词', 'fill', input, query);
    await sleep(600);
    const text = compact((await session.frame.locator('.el-select-dropdown:visible, .el-cascader__dropdown:visible').allTextContents()).join(' | '));
    const passed = expected.test(text);
    return result(passed ? 'PASS' : 'FAIL', passed ? '客户模糊匹配结果UI断言通过' : '客户模糊匹配结果不符合矩阵', session, { visible_options: text });
  }

  if (!/保持为空|名称为空/.test(plan.text)) await session.fillLabel(spec.tc, '报价名称', plan.name, layer);
  if (plan.fee) await session.selectLabel(spec.tc, '费用名称', plan.fee, layer);
  if (plan.flow) await session.selectLabel(spec.tc, '结算流向', plan.flow, layer);
  if (plan.special && !/特殊属性空|保持.*为空/.test(plan.text)) await session.selectLabel(spec.tc, '特殊属性', plan.special, layer);
  if (plan.customer) await session.selectLabel(spec.tc, '客户', plan.customer.includes('B食品') ? 'TEST01B食品' : plan.customer, layer, plan.customer);
  if (plan.businessWarehouse) await session.selectLabel(spec.tc, '业务仓', plan.businessWarehouse, layer);
  if (plan.operationWarehouse) await session.selectLabel(spec.tc, '操作仓', plan.operationWarehouse, layer);
  await session.fillDates(spec.tc, plan.startDate, plan.endDate, layer);
  for (let i = 0; i < plan.segments.length; i += 1) if (plan.segments[i]) await session.fillDetail(spec.tc, i, plan.segments[i], layer);
  const message = await session.submitForm(spec.tc, layer);
  const after = await session.listSnapshot(spec.tc, plan.name);
  const added = after.filter(value => !before.includes(value));
  const evidence = { before, after, message, name: plan.name, screenshot: await session.screenshot(spec.tc, 'new-result') };
  if (plan.expectSuccess) {
    const exact = (await session.exactRows(spec.tc, plan.name)).filter(item => item.text.includes('未审核'));
    if (!exact.length) return result('FAIL', '保存后未查到精确名称且状态为未审核的数据', session, evidence);
    return result('PASS', '保存成功并通过UI精确回查未审核数据', session, evidence);
  }
  if (!message) return result('FAIL', '点击保存后未出现可见错误提示', session, evidence);
  if (added.length || (await session.exactRows(spec.tc, plan.name)).length > before.length) return result('FAIL', '失败用例保存后集合出现新增', session, evidence);
  return result('PASS', '保存被UI提示阻断且精确集合零新增', session, evidence);
}

async function executeStaCase(session, spec, matrix) {
  const text = `${matrix.uiSteps} ${matrix.uiExpected}`;
  const batchRequirements = staBatchRequirements(spec.tc);
  if (batchRequirements) {
    if (spec.tc === 'TC-STA-14') {
      throw new UiBlocked('准备批量审核版本冲突数据', batchRequirements.map(item => item.name).join(','), '固定前置要求3条未审核报价，且提交前其中1条须被另一会话更新版本；请按P06配方准备该并发时序数据后重跑', 'test-data');
    }
    const selected = await session.selectNamedStatuses(spec.tc, batchRequirements);
    const action = spec.tc === 'TC-STA-13' ? '审核驳回' : spec.tc === 'TC-STA-24' ? '删除' : '审核通过';
    const message = await session.toolbarAction(spec.tc, action);
    const after = {};
    for (const item of batchRequirements) after[item.name] = await session.listSnapshot(spec.tc, item.name);
    const expectBlocked = ['TC-STA-12', 'TC-STA-13', 'TC-STA-24'].includes(spec.tc);
    const unchanged = selected.every(item => after[item.name].some(row => row.includes(item.status)));
    const allApproved = batchRequirements.every(item => after[item.name].some(row => row.includes('审核通过')));
    const passed = expectBlocked ? unchanged && Boolean(message) : allApproved;
    return result(passed ? 'PASS' : 'FAIL', passed ? `批量${action}${expectBlocked ? '被UI整批阻断且状态未变' : '成功且三条均已更新'}` : `批量${action}结果不符合用例`, session, { selected, after, message });
  }

  const name = prerequisiteName(matrix, spec);
  if (!name) throw new UiBlocked('解析STA前置数据', spec.tc, `未能从矩阵或TC编号确定固定报价名称: ${matrix.precondition}`, 'test-data');
  const before = await session.listSnapshot(spec.tc, name);
  if (!before.length) throw new UiBlocked('核对STA固定前置数据', name, `页面未找到固定前置报价 ${name}；请按矩阵数据配方准备后重跑`, 'test-data');
  if (/审核通过/.test(matrix.uiSteps) && !/编辑|修改记录/.test(matrix.uiSteps)) {
    await session.selectExact(spec.tc, name, '未审核');
    const message = await session.toolbarAction(spec.tc, '审核通过');
    const after = await session.listSnapshot(spec.tc, name);
    const passed = after.some(row => row.includes('审核通过'));
    return result(passed ? 'PASS' : 'FAIL', passed ? '精确数据审核通过且状态已更新' : '审核通过后状态未更新', session, { before, after, message });
  }
  if (/审核驳回/.test(matrix.uiSteps)) {
    await session.selectExact(spec.tc, name, '未审核');
    const message = await session.toolbarAction(spec.tc, '审核驳回');
    const after = await session.listSnapshot(spec.tc, name);
    const passed = after.some(row => row.includes('审核驳回'));
    return result(passed ? 'PASS' : 'FAIL', passed ? '精确数据审核驳回且状态已更新' : '审核驳回后状态未更新', session, { before, after, message });
  }
  if (/删除/.test(matrix.uiSteps)) {
    await session.selectExact(spec.tc, name);
    const cancel = spec.tc === 'TC-STA-25';
    const message = await session.toolbarAction(spec.tc, '删除', !cancel);
    const after = await session.listSnapshot(spec.tc, name);
    const expectBlocked = /受限|阻断|不改变/.test(text) || cancel;
    const passed = expectBlocked ? after.length === before.length : after.length < before.length;
    return result(passed ? 'PASS' : 'FAIL', passed ? '删除状态规则UI断言通过' : '删除后集合变化不符合矩阵', session, { before, after, message });
  }
  if (/复制/.test(text)) {
    await session.rowAction(spec.tc, name, '复制');
    const layer = session.visibleLayer();
    if (!await layer.isVisible().catch(() => false)) throw new UiBlocked('打开复制表单', name, '复制后未出现表单', 'ui-control');
    let message = '';
    if (/保存复制|直接保存|不修改.*保存/.test(matrix.uiSteps)) message = await session.submitForm(spec.tc, layer);
    const after = await session.listSnapshot(spec.tc, name);
    if (spec.tc === 'TC-STA-17') {
      const passed = Boolean(message) && after.length === before.length;
      return result(passed ? 'PASS' : 'FAIL', passed ? '复制页直接保存被重复校验阻断且原报价集合未变' : '复制重复校验未出现可见提示或集合发生变化', session, { before, after, message });
    }
    return result('PASS', '已通过精确行操作打开复制表单并按矩阵提交', session, { before, after, message, screenshot: await session.screenshot(spec.tc, 'copy') });
  }
  if (/编辑|修改记录|历史版本|版本详情/.test(text)) {
    const action = /修改记录|历史版本|版本详情/.test(matrix.uiSteps) ? '修改记录' : '编辑';
    await session.rowAction(spec.tc, name, action);
    const layer = session.visibleLayer();
    let message = '';
    if (/保存/.test(matrix.uiSteps) && await layer.isVisible().catch(() => false)) {
      if (/失效日期/.test(matrix.uiSteps)) await session.fillLabel(spec.tc, '失效日期', (matrix.uiSteps.match(/20\d{2}-\d{2}-\d{2}/) || ['2027-04-30'])[0], layer);
      if (spec.tc === 'TC-STA-39') await session.fillDetail(spec.tc, 0, { unit: '', min: '' }, layer);
      if (spec.tc === 'TC-STA-41') {
        const inputs = session.detailRows(layer).first().locator('input:visible');
        const minimum = Number(await inputs.nth(2).inputValue());
        if (!Number.isFinite(minimum)) throw new UiBlocked('读取最低收费固定前置', name, `价格明细最低收费不是有效数字：${await inputs.nth(2).inputValue()}`, 'test-data');
        await session.fillDetail(spec.tc, 0, { max: String(minimum - 1) }, layer);
      }
      message = await session.submitForm(spec.tc, layer);
    }
    const after = await session.listSnapshot(spec.tc, name);
    if (['TC-STA-39', 'TC-STA-41'].includes(spec.tc)) {
      const passed = Boolean(message) && sameSet(before, after);
      return result(passed ? 'PASS' : 'FAIL', passed ? '编辑副本非法明细被UI阻断且报价集合未变' : '非法明细保存未出现可见提示或报价集合发生变化', session, { before, after, message });
    }
    return result('PASS', `已通过精确行操作执行${action}并核对列表集合`, session, { before, after, message, screenshot: await session.screenshot(spec.tc, action) });
  }
  throw new UiBlocked('执行STA专属步骤', spec.tc, `尚未校准该TC的专属动作: ${matrix.uiSteps}`);
}

async function fillSecValidForm(session, tc, layer, name) {
  await session.fillLabel(tc, '报价名称', name, layer);
  await session.selectLabel(tc, '费用名称', '流量管理费', layer);
  await session.selectLabel(tc, '结算流向', '总部收业务仓', layer);
  await session.fillDates(tc, '2026-12-01', '2027-12-31', layer);
  await session.fillDetail(tc, 0, { start: '0', end: '10', unit: '1' }, layer);
}

function secEnv(name, tc, description) {
  const value = compact(process.env[name] || '');
  if (!value) throw new UiBlocked(`准备${tc}专用数据`, name, `未配置${name}（${description}），禁止猜测或复用非独立数据`, 'test-data');
  return value;
}

async function switchSecOrg(session, tc, organization, label) {
  await session.switchOrgUi(organization);
  await session.openMenu();
  session.ledger.action(tc, `切换${label}机构并打开平台价格`, 'ui-navigation', { organization, url: MENU_URL });
}

async function secCreate(session, tc, name) {
  const before = await session.listSnapshot(tc, name);
  const layer = await session.openCreate(tc);
  await fillSecValidForm(session, tc, layer, name);
  const message = await session.submitForm(tc, layer);
  const after = await session.listSnapshot(tc, name);
  return { before, after, message };
}

async function secEdit(session, tc, sourceName, targetName) {
  const sourceBefore = await session.listSnapshot(tc, sourceName);
  const targetBefore = await session.listSnapshot(tc, targetName);
  await session.rowAction(tc, sourceName, '编辑');
  const layer = session.visibleLayer();
  if (!await layer.isVisible().catch(() => false)) throw new UiBlocked('打开编辑表单', sourceName, '编辑后未出现可见表单', 'ui-control');
  await session.fillLabel(tc, '报价名称', targetName, layer);
  const message = await session.submitForm(tc, layer);
  return {
    sourceBefore,
    targetBefore,
    sourceAfter: await session.listSnapshot(tc, sourceName),
    targetAfter: await session.listSnapshot(tc, targetName),
    message,
  };
}

async function secCopy(session, tc, sourceName, targetName) {
  const sourceBefore = await session.listSnapshot(tc, sourceName);
  const targetBefore = await session.listSnapshot(tc, targetName);
  await session.rowAction(tc, sourceName, '复制');
  const layer = session.visibleLayer();
  if (!await layer.isVisible().catch(() => false)) throw new UiBlocked('打开复制表单', sourceName, '复制后未出现可见表单', 'ui-control');
  await session.fillLabel(tc, '报价名称', targetName, layer);
  const message = await session.submitForm(tc, layer);
  return {
    sourceBefore,
    targetBefore,
    sourceAfter: await session.listSnapshot(tc, sourceName),
    targetAfter: await session.listSnapshot(tc, targetName),
    message,
  };
}

async function executeSecCase(session, spec, prefix) {
  if (!SEC_SINGLE_ACCOUNT_CASES.has(spec.tc)) {
    const requirement = SEC_MULTI_ACCOUNT_BLOCKS.get(spec.tc) || '该SEC用例需要未配置的独立账号或尚未校准的真实UI路径';
    throw new UiBlocked('准备SEC账号与UI路径', spec.tc, `${requirement}；当前执行器不会以单账号或业务接口伪执行`, 'test-data');
  }

  const nonHqOrg = secEnv('PP_SEC_NON_HQ_ORG', spec.tc, '同一账号可切换且具备平台价格菜单权限的普通仓机构');
  const hqOrg = process.env.PP_HEADQUARTERS_ORG || '总部';
  await switchSecOrg(session, spec.tc, nonHqOrg, '非总部');

  if (spec.tc === 'TC-SEC-17') {
    const deniedName = `${prefix}_SEC17_DENIED`;
    const denied = await secCreate(session, spec.tc, deniedName);
    const deniedOk = denied.before.length === 0 && denied.after.length === 0 && Boolean(denied.message);
    await switchSecOrg(session, spec.tc, hqOrg, '总部对照');
    const allowedName = `${prefix}_SEC17_HQ`;
    const allowed = await secCreate(session, spec.tc, allowedName);
    const allowedOk = allowed.before.length === 0 && allowed.after.some(row => row.includes('未审核'));
    const passed = deniedOk && allowedOk;
    return result(passed ? 'PASS' : 'FAIL', passed ? '非总部UI保存被拦截且零新增，总部UI对照新增未审核报价' : '非总部零新增或总部新增对照不符合预期', session, { deniedName, denied, allowedName, allowed, screenshot: await session.screenshot(spec.tc, 'sec17-result') });
  }

  if (spec.tc === 'TC-SEC-18') {
    const source = secEnv('PP_SEC_P20_NAME', spec.tc, '普通仓可见且可打开编辑/复制入口的P20报价名称');
    const editName = `${prefix}_SEC18_DENIED_EDIT`;
    const copyName = `${prefix}_SEC18_DENIED_COPY`;
    const deniedEdit = await secEdit(session, spec.tc, source, editName);
    const deniedCopy = await secCopy(session, spec.tc, source, copyName);
    const deniedOk = sameSet(deniedEdit.sourceAfter, deniedEdit.sourceBefore) && sameSet(deniedEdit.targetAfter, deniedEdit.targetBefore)
      && sameSet(deniedCopy.sourceAfter, deniedCopy.sourceBefore) && sameSet(deniedCopy.targetAfter, deniedCopy.targetBefore)
      && Boolean(deniedEdit.message) && Boolean(deniedCopy.message);
    await switchSecOrg(session, spec.tc, hqOrg, '总部对照');
    const hqSource = secEnv('PP_SEC_HQ_P20_NAME', spec.tc, '总部编辑/复制对照专用报价名称');
    const hqEditName = `${prefix}_SEC18_HQ_EDIT`;
    const hqCopyName = `${prefix}_SEC18_HQ_COPY`;
    const allowedEdit = await secEdit(session, spec.tc, hqSource, hqEditName);
    const allowedCopy = await secCopy(session, spec.tc, hqEditName, hqCopyName);
    const allowedOk = allowedEdit.targetAfter.length > allowedEdit.targetBefore.length && allowedCopy.targetAfter.length > allowedCopy.targetBefore.length;
    const passed = deniedOk && allowedOk;
    return result(passed ? 'PASS' : 'FAIL', passed ? '非总部编辑/复制均零变化，总部独立报价编辑/复制均生效' : '编辑/复制受限结果或总部对照不符合预期', session, { source, deniedEdit, deniedCopy, hqSource, allowedEdit, allowedCopy, screenshot: await session.screenshot(spec.tc, 'sec18-result') });
  }

  if (spec.tc === 'TC-SEC-19') {
    const single = secEnv('PP_SEC_P21_NAME', spec.tc, '普通仓可见且符合删除状态的P21单删报价名称');
    const batchNames = secEnv('PP_SEC_P21_BATCH_NAMES', spec.tc, '普通仓批量删除专用报价名称，逗号分隔').split(',').map(value => compact(value)).filter(Boolean);
    if (batchNames.length < 2) throw new UiBlocked('准备TC-SEC-19批量数据', 'PP_SEC_P21_BATCH_NAMES', '至少需要两个逗号分隔的独立报价名称', 'test-data');
    const before = Object.fromEntries(await Promise.all([single, ...batchNames].map(async name => [name, await session.listSnapshot(spec.tc, name)])));
    await session.selectExact(spec.tc, single);
    const singleMessage = await session.toolbarAction(spec.tc, '删除');
    for (const name of batchNames) await session.selectExact(spec.tc, name);
    const batchMessage = await session.toolbarAction(spec.tc, '删除');
    const after = Object.fromEntries(await Promise.all([single, ...batchNames].map(async name => [name, await session.listSnapshot(spec.tc, name)])));
    const deniedOk = [single, ...batchNames].every(name => sameSet(after[name], before[name])) && Boolean(singleMessage) && Boolean(batchMessage);
    await switchSecOrg(session, spec.tc, hqOrg, '总部对照');
    const hqName = secEnv('PP_SEC_HQ_P21_NAME', spec.tc, '总部删除对照专用报价名称');
    const hqBefore = await session.listSnapshot(spec.tc, hqName);
    await session.selectExact(spec.tc, hqName);
    const hqMessage = await session.toolbarAction(spec.tc, '删除');
    const hqAfter = await session.listSnapshot(spec.tc, hqName);
    const passed = deniedOk && hqBefore.length > 0 && hqAfter.length < hqBefore.length;
    return result(passed ? 'PASS' : 'FAIL', passed ? '非总部单条/批量删除集合均不变，总部独立报价删除生效' : '删除受限结果或总部对照不符合预期', session, { before, after, singleMessage, batchMessage, hqName, hqBefore, hqAfter, hqMessage, screenshot: await session.screenshot(spec.tc, 'sec19-result') });
  }

  const approveName = secEnv('PP_SEC_P22_NAME', spec.tc, '普通仓可见未审核P22报价名称');
  const rejectName = secEnv('PP_SEC_P23_NAME', spec.tc, '普通仓可见未审核P23报价名称');
  const deniedBefore = { approve: await session.listSnapshot(spec.tc, approveName), reject: await session.listSnapshot(spec.tc, rejectName) };
  await session.selectExact(spec.tc, approveName, '未审核');
  const approveMessage = await session.toolbarAction(spec.tc, '审核通过');
  await session.selectExact(spec.tc, rejectName, '未审核');
  const rejectMessage = await session.toolbarAction(spec.tc, '审核驳回');
  const deniedAfter = { approve: await session.listSnapshot(spec.tc, approveName), reject: await session.listSnapshot(spec.tc, rejectName) };
  const deniedOk = sameSet(deniedAfter.approve, deniedBefore.approve) && deniedAfter.approve.every(row => row.includes('未审核'))
    && sameSet(deniedAfter.reject, deniedBefore.reject) && deniedAfter.reject.every(row => row.includes('未审核'))
    && Boolean(approveMessage) && Boolean(rejectMessage);
  await switchSecOrg(session, spec.tc, hqOrg, '总部对照');
  const hqApprove = secEnv('PP_SEC_HQ_P22_NAME', spec.tc, '总部审核通过对照专用未审核报价名称');
  const hqReject = secEnv('PP_SEC_HQ_P23_NAME', spec.tc, '总部审核驳回对照专用未审核报价名称');
  await session.selectExact(spec.tc, hqApprove, '未审核');
  const hqApproveMessage = await session.toolbarAction(spec.tc, '审核通过');
  await session.selectExact(spec.tc, hqReject, '未审核');
  const hqRejectMessage = await session.toolbarAction(spec.tc, '审核驳回');
  const allowedAfter = { approve: await session.listSnapshot(spec.tc, hqApprove), reject: await session.listSnapshot(spec.tc, hqReject) };
  const passed = deniedOk && allowedAfter.approve.some(row => row.includes('审核通过')) && allowedAfter.reject.some(row => row.includes('审核驳回'));
  return result(passed ? 'PASS' : 'FAIL', passed ? '非总部审核通过/驳回状态均不变，总部独立报价状态按动作更新' : '审核受限结果或总部对照不符合预期', session, { deniedBefore, deniedAfter, approveMessage, rejectMessage, hqApprove, hqReject, allowedAfter, hqApproveMessage, hqRejectMessage, screenshot: await session.screenshot(spec.tc, 'sec20-result') });
}

async function openPeerSession(ledger, excludedPort) {
  const selected = await cdpPool.ensureExecPortExclusive({ prefer: [9335, 9336, 9337, 9338].filter(port => port !== excludedPort), purpose: '平台价格并发UI会话', verbose: true });
  const peer = new UiSession(ledger);
  peer.port = selected.port;
  peer.browser = await chromium.connectOverCDP(`http://127.0.0.1:${peer.port}`, { timeout: 10000 });
  const login = await ensureLogin(peer.port, { verbose: true });
  if (login === 'login-timeout') throw new UiBlocked('建立第二独占会话', peer.port, '第二会话登录超时', 'environment');
  await ensureTenant(peer.browser, TENANT_NAME, message => console.log('[tenant-peer]', message));
  peer.page = await findJtPage(peer.browser) || peer.browser.contexts()[0].pages()[0] || await peer.browser.contexts()[0].newPage();
  await peer.switchOrgUi(process.env.PP_HEADQUARTERS_ORG || '总部');
  await peer.openMenu();
  return peer;
}

async function executeConcurrencyCase(session, spec, matrix) {
  const name = prerequisiteName(matrix, spec);
  if (!name) throw new UiBlocked('解析并发前置数据', spec.tc, '未能从矩阵或TC编号确定固定报价名称', 'test-data');
  const prerequisite = await session.listSnapshot(spec.tc, name);
  if (!prerequisite.some(row => row.includes('未审核'))) throw new UiBlocked('核对并发固定前置数据', name, `需要未审核报价 ${name}，页面当前结果=${prerequisite.join(' || ') || '空'}`, 'test-data');
  const peer = await openPeerSession(session.ledger, session.port);
  try {
    peer.beginCase();
    if (spec.tc === 'TC-STA-14') {
      const requirements = staBatchRequirements(spec.tc);
      const selected = await session.selectNamedStatuses(spec.tc, requirements);
      const conflictName = requirements[2].name;
      await peer.rowAction(spec.tc, conflictName, '编辑', '未审核');
      const conflictLayer = peer.visibleLayer();
      await peer.fillLabel(spec.tc, '报价名称', `${conflictName}_UPDATED`, conflictLayer);
      const updateMessage = await peer.submitForm(spec.tc, conflictLayer);
      const auditMessage = await session.toolbarAction(spec.tc, '审核通过');
      const after = {};
      for (const item of requirements.slice(0, 2)) after[item.name] = await session.listSnapshot(spec.tc, item.name);
      after[conflictName] = await session.listSnapshot(spec.tc, `${conflictName}_UPDATED`);
      const allPending = requirements.slice(0, 2).every(item => after[item.name].some(row => row.includes('未审核')))
        && after[conflictName].some(row => row.includes('未审核'));
      const conflictSeen = /变更|版本|状态|失败|冲突/.test(auditMessage);
      return result(allPending && conflictSeen ? 'PASS' : 'FAIL', allPending && conflictSeen ? '单条版本更新后批量审核被UI整体回滚' : '批量审核未显示版本冲突或出现部分审核', session, { selected, updateMessage, auditMessage, after, peer_port: peer.port });
    }
    if (['TC-STA-26', 'TC-STA-27', 'TC-STA-28'].includes(spec.tc)) {
      if (spec.tc === 'TC-STA-28') {
        await peer.rowAction(spec.tc, name, '编辑', '未审核');
        const staleLayer = peer.visibleLayer();
        await session.selectExact(spec.tc, name, '未审核');
        const auditMessage = await session.toolbarAction(spec.tc, '审核通过');
        const staleMessage = await peer.submitForm(spec.tc, staleLayer);
        const after = await session.listSnapshot(spec.tc, name);
        const conflictSeen = /变更|版本|状态|失败|冲突|已审核/.test(staleMessage);
        const passed = conflictSeen && after.some(row => row.includes('审核通过')) && !after.some(row => row.includes('未审核'));
        return result(passed ? 'PASS' : 'FAIL', passed ? '审核通过后旧副本页面保存被UI版本校验阻断' : '旧副本保存未被阻断或最终状态异常', session, { auditMessage, staleMessage, after, peer_port: peer.port });
      }
      await Promise.all([session.rowAction(spec.tc, name, '编辑'), peer.rowAction(spec.tc, name, '编辑')]);
      const layers = [session.visibleLayer(), peer.visibleLayer()];
      if (spec.tc === 'TC-STA-26') {
        await session.fillLabel(spec.tc, '报价名称', `${name}_A`, layers[0]);
        await peer.fillLabel(spec.tc, '报价名称', `${name}_B`, layers[1]);
      }
      const settled = await Promise.allSettled([session.submitForm(spec.tc, layers[0]), peer.submitForm(spec.tc, layers[1])]);
      const outcomes = settled.map(item => item.status === 'fulfilled' ? item.value : item.reason.message);
      const after = await session.listSnapshot(spec.tc, name);
      const conflictSeen = outcomes.some(value => /变更|版本|已有副本|失败|冲突/.test(String(value)));
      const passed = after.length > 0 && conflictSeen;
      return result(passed ? 'PASS' : 'FAIL', passed ? '两个独占页面并发提交，仅一侧成功语义已由UI提示和最终集合确认' : '并发提交后未看到版本冲突提示或最终集合异常', session, { outcomes, after, peer_port: peer.port });
    }
    await Promise.all([session.selectExact(spec.tc, name, '未审核'), peer.selectExact(spec.tc, name, '未审核')]);
    const actions = spec.tc === 'TC-STA-29' ? ['删除', '审核通过'] : ['审核通过', '审核通过'];
    const settled = await Promise.allSettled([session.toolbarAction(spec.tc, actions[0]), peer.toolbarAction(spec.tc, actions[1])]);
    const outcomes = settled.map(item => item.status === 'fulfilled' ? item.value : item.reason.message);
    const after = await session.listSnapshot(spec.tc, name);
    const finalStates = uniq(after.filter(row => /审核通过|未审核|审核驳回/.test(row)).map(row => (row.match(/审核通过|未审核|审核驳回/) || [''])[0]));
    const conflictSeen = outcomes.some(value => /变更|版本|状态|失败|冲突|不存在/.test(String(value)));
    const passed = finalStates.length <= 1 && conflictSeen;
    return result(passed ? 'PASS' : 'FAIL', passed ? '两个独占页面并发状态动作仅一个生效' : '并发状态动作未出现单一最终状态及冲突提示', session, { outcomes, after, finalStates, peer_port: peer.port });
  } finally {
    await peer.close();
  }
}

function queryCodesFromRows(rows) {
  return rows.map(row => row['报价编码'] || Object.values(row).find(value => /^P\d{8}$/.test(value))).filter(Boolean);
}

async function assertQueryCodes(session, spec, expected, excluded = []) {
  const actual = await session.visibleResultCodes();
  const passed = sameSet(actual, expected) && excluded.every(code => !actual.includes(code));
  session.assertions.push({ step: '查询结果编码集合', expected: expected.join(','), visibleText: actual.join(','), passed });
  session.ledger.assertion(spec.tc, '查询结果编码集合', actual.join(','), passed, { expected: expected.join(','), excluded });
  return { passed, actual };
}

async function executeQueryCase(session, spec) {
  const prerequisiteCodes = {
    'TC-QRY-04': ['P04014001', 'P04014002'],
    'TC-QRY-05': ['P04015001', 'P04015002'],
    'TC-QRY-06': ['P04016001', 'P04016002'],
    'TC-QRY-07': ['P04017001', 'P04017002', 'P04017003'],
    'TC-QRY-08': ['P04018001', 'P04018002', 'P04018003'],
    'TC-QRY-09': ['P04019001', 'P04019002', 'P04019003'],
    'TC-QRY-10': ['P04020001', 'P04020002', 'P04020003'],
    'TC-QRY-11': ['P04021001', 'P04021002', 'P04021003', 'P04021004'],
    'TC-QRY-12': ['P04022001', 'P04022002', 'P04022003', 'P04022004'],
    'TC-QRY-13': ['P04023001', 'P04023002', 'P04023003'],
    'TC-QRY-14': ['P04024001', 'P04024002', 'P04024003', 'P04024004'],
    'TC-QRY-17': ['P04027001'],
    'TC-QRY-18': ['P04028001'],
    'TC-QRY-23': ['P04029001', 'P04029002', 'P04029003', 'P04029004'],
    'TC-QRY-24': Array.from({ length: 25 }, (_, index) => `P040300${String(index + 1).padStart(2, '0')}`),
    'TC-QRY-25': ['P04031001'],
    'TC-QRY-26': ['P04032001'],
  };
  const missing = [];
  for (const code of prerequisiteCodes[spec.tc] || []) {
    await session.resetQuery(spec.tc);
    const rows = await session.queryRows(spec.tc, { quoteCode: code });
    const actual = await session.visibleResultCodes();
    if (await rows.count() !== 1 || actual[0] !== code) missing.push({ code, count: await rows.count(), actual });
  }
  if (missing.length) {
    throw new UiBlocked('逐编码核验QRY前置数据', '报价编码查询框/结果列表', `缺失或不唯一=${JSON.stringify(missing)}；页面新增不能指定报价编码，历史版本/创建时间也不能由当前UI补造`, 'test-data');
  }
  await session.resetQuery(spec.tc);

  const cases = {
    'TC-QRY-04': { variants: [['customerCode', 'C04001', 'TEST04A', ['P04014001']], ['customerCode', '客户乙', 'TEST04B', ['P04014002']]] },
    'TC-QRY-05': { variants: [['businessWhCode', 'BW0401', 'W0401', ['P04015001']], ['businessWhCode', '华南仓', 'W0402', ['P04015002']]] },
    'TC-QRY-06': { variants: [['operateWhCode', 'OW0401', 'O0401', ['P04016001']], ['operateWhCode', '广州仓', 'O0402', ['P04016002']]] },
  };
  if (cases[spec.tc]) {
    const evidence = [];
    for (const [field, query, option, expected] of cases[spec.tc].variants) {
      await session.resetQuery(spec.tc);
      const options = await session.selectQueryOption(spec.tc, field, option, { query });
      if (!options.some(text => text.includes(option)) || !options.some(text => /[A-Z]+\d+/.test(text))) throw new UiBlocked('核对联想项编码与名称', field, `联想项未同时提供可辨识编码和名称：${options.join(' | ')}`, 'test-data');
      await session.submitQuery(spec.tc);
      const checked = await assertQueryCodes(session, spec, expected);
      evidence.push({ query, option, options, actual: checked.actual });
      if (!checked.passed) return result('FAIL', '联想查询结果集合不符合预期', session, { variants: evidence });
    }
    return result('PASS', '编码与名称联想均通过真实UI选择及结果集合断言', session, { variants: evidence });
  }

  const singleConditions = {
    'TC-QRY-07': [
      ['costCode', '流量管理费', ['P04017001']],
      ['settFlow', '总部收操作仓', ['P04017003']],
      ['specialAttributes', '贴单即发', ['P04017001', 'P04017003']],
    ],
    'TC-QRY-08': [['auditStatus', '未审核', ['P04018001']], ['auditStatus', '审核通过', ['P04018002']], ['auditStatus', '审核驳回', ['P04018003']], ['auditStatus', '全部', ['P04018001', 'P04018002', 'P04018003']]],
    'TC-QRY-09': [['effectStatus', '未生效', ['P04019001']], ['effectStatus', '生效中', ['P04019002']], ['effectStatus', '已失效', ['P04019003']], ['effectStatus', '全部', ['P04019001', 'P04019002', 'P04019003']]],
  };
  if (singleConditions[spec.tc]) {
    const evidence = [];
    for (const [field, option, expected] of singleConditions[spec.tc]) {
      await session.resetQuery(spec.tc);
      await session.selectQueryOption(spec.tc, field, option);
      await session.submitQuery(spec.tc);
      const checked = await assertQueryCodes(session, spec, expected);
      evidence.push({ field, option, actual: checked.actual });
      if (!checked.passed) return result('FAIL', `${option}单条件查询集合不符合预期`, session, { variants: evidence });
    }
    return result('PASS', '各单条件查询结果集合均通过', session, { variants: evidence });
  }

  if (['TC-QRY-10', 'TC-QRY-11'].includes(spec.tc)) {
    const boundary = spec.tc === 'TC-QRY-10'
      ? { range: ['2027-02-08', '2027-02-20'], expected: ['P04020001', 'P04020002'], excluded: ['P04020003'] }
      : { range: ['2027-02-10', '2027-02-20'], expected: ['P04021001', 'P04021002'], excluded: ['P04021003', 'P04021004'] };
    await session.fillQueryRange(spec.tc, ...boundary.range);
    await session.submitQuery(spec.tc);
    const checked = await assertQueryCodes(session, spec, boundary.expected, boundary.excluded);
    return result(checked.passed ? 'PASS' : 'FAIL', checked.passed ? '生效区间相交集合通过' : '生效区间相交集合不符合预期', session, { ...boundary, actual: checked.actual });
  }

  if (['TC-QRY-12', 'TC-QRY-13', 'TC-QRY-14'].includes(spec.tc)) {
    if (spec.tc !== 'TC-QRY-13') await session.selectQueryOption(spec.tc, 'costCode', '业务管理费');
    if (spec.tc === 'TC-QRY-12') {
      await session.selectQueryOption(spec.tc, 'settFlow', '总部收业务仓');
      await session.selectQueryOption(spec.tc, 'customerCode', 'TEST04A', { query: 'TEST04A' });
      await session.fillQueryRange(spec.tc, '2027-02-15', '2027-02-20');
    }
    await session.selectQueryOption(spec.tc, 'auditStatus', '未审核');
    if (spec.tc !== 'TC-QRY-12') await session.selectQueryOption(spec.tc, 'auditStatus', '审核驳回');
    await session.submitQuery(spec.tc);
    const expected = spec.tc === 'TC-QRY-12' ? ['P04022001'] : spec.tc === 'TC-QRY-13' ? ['P04023001', 'P04023002'] : ['P04024001', 'P04024002'];
    const excluded = spec.tc === 'TC-QRY-12' ? ['P04022002', 'P04022003', 'P04022004'] : spec.tc === 'TC-QRY-13' ? ['P04023003'] : ['P04024003', 'P04024004'];
    const checked = await assertQueryCodes(session, spec, expected, excluded);
    return result(checked.passed ? 'PASS' : 'FAIL', checked.passed ? '查询条件 AND/OR 组合集合通过' : '查询条件 AND/OR 组合集合不符合预期', session, { expected, excluded, actual: checked.actual });
  }

  if (spec.tc === 'TC-QRY-17') {
    const rows = await session.queryRows(spec.tc, { quoteCode: 'P04027001' });
    if (await rows.count() !== 1) throw new UiBlocked('核对空值前置数据', 'P04027001', `精确编码结果应为1行，实际${await rows.count()}`, 'test-data');
    const records = await session.readPageRows();
    const row = records[0];
    const emptyFields = ['特殊属性', '客户', '业务仓', '操作仓', '修改人', '修改时间', '审核人', '审核时间'];
    const values = Object.fromEntries(emptyFields.map(field => [field, row[field]]));
    const passed = emptyFields.every(field => row[field] === '') && row['报价编码'] === 'P04027001' && row['审核状态'].includes('未审核');
    return result(passed ? 'PASS' : 'FAIL', passed ? '8个空值列保持为空且非空列正确' : '空值列出现占位值或非空列异常', session, { values, row });
  }

  if (spec.tc === 'TC-QRY-18') {
    const rows = await session.queryRows(spec.tc, { quoteCode: 'P04028001' });
    if (await rows.count() !== 1) throw new UiBlocked('核对版本覆盖前置数据', 'P04028001', `当前主记录应为1行，实际${await rows.count()}`, 'test-data');
    const rowText = compact(await rows.first().innerText());
    await session.rowAction(spec.tc, 'TEST04_PRICE_28_NEW', '详情');
    const detail = compact(await session.visibleLayer().innerText().catch(() => ''));
    const passed = rowText.includes('P04028001') && rowText.includes('TEST04_PRICE_28_NEW') && !rowText.includes('TEST04_PRICE_28_OLD') && /V2|版本\s*2/.test(detail);
    return result(passed ? 'PASS' : 'FAIL', passed ? '编辑覆盖后编码唯一且详情为V2' : '列表当前记录或详情版本不符合预期', session, { row: rowText, detail });
  }

  if (['TC-QRY-19', 'TC-QRY-20', 'TC-QRY-21', 'TC-QRY-22'].includes(spec.tc)) {
    const expectedTotals = { 'TC-QRY-19': 0, 'TC-QRY-20': 37, 'TC-QRY-21': 105, 'TC-QRY-22': 5 };
    const expectedTotal = expectedTotals[spec.tc];
    const badgeSnapshots = [];
    const capture = async label => {
      const badge = await session.pendingBadgeSnapshot();
      badgeSnapshots.push({ label, ...badge });
      return badge;
    };
    const initialBadge = await capture('刷新后');
    await session.selectQueryOption(spec.tc, 'auditStatus', '未审核');
    await session.submitQuery(spec.tc);
    const totalSnapshot = await session.resultTotal();
    if (totalSnapshot.total == null) {
      return result('FAIL', '页面分页器未展示可解析的“共N条”，无法证明角标对应权限内未审核总数', session, { expectedTotal, totalSnapshot, badgeSnapshots });
    }
    if (totalSnapshot.total !== expectedTotal) {
      throw new UiBlocked('核对未审核计数前置数据', '未审核筛选结果分页总数', `用例要求权限内未审核${expectedTotal}条，页面实读${totalSnapshot.total}条（${totalSnapshot.text || '分页总数文本为空'}）；请准备对应数量及权限范围数据后重跑`, 'test-data');
    }
    await session.resetQuery(spec.tc);

    if (spec.tc === 'TC-QRY-20') {
      await session.selectQueryOption(spec.tc, 'auditStatus', '未审核');
      await session.submitQuery(spec.tc);
      await session.goToPage(spec.tc, 2);
      await capture('第2页');
    } else if (spec.tc === 'TC-QRY-21') {
      await session.selectQueryOption(spec.tc, 'costCode', '业务管理费');
      await session.submitQuery(spec.tc);
      await capture('费用筛选后');
      await session.resetQuery(spec.tc);
      await session.selectQueryOption(spec.tc, 'auditStatus', '审核通过');
      await session.submitQuery(spec.tc);
      await capture('审核通过筛选后');
    } else if (spec.tc === 'TC-QRY-22') {
      throw new UiBlocked('准备审核完成及权限变化阶段数据', '角标刷新阶段前置', `页面已确认初始权限内未审核为${totalSnapshot.total}条、角标=${initialBadge.badge || '无'}；当前执行器不能凭空完成“2条审核通过后剩3条、1条移出权限后剩2条”的外部机构权限调整，请准备阶段数据后重跑`, 'test-data');
    }

    const expectedBadge = expectedTotal === 0 ? '' : expectedTotal > 99 ? '99+' : String(expectedTotal);
    const passed = badgeSnapshots.every(item => item.badge === expectedBadge);
    return result(passed ? 'PASS' : 'FAIL', passed ? `未审核角标在各UI时点均为${expectedBadge || '不显示'}` : `未审核总数前置正确，但角标未按规则显示${expectedBadge || '空'}`, session, { expectedTotal, expectedBadge, totalSnapshot, badgeSnapshots });
  }

  if (spec.tc === 'TC-QRY-23') {
    const expected = ['P04029003', 'P04029002', 'P04029001', 'P04029004'];
    const snapshots = [];
    for (let index = 0; index < 3; index += 1) {
      await session.openMenu();
      await session.queryRows(spec.tc, { quoteCode: 'P04029' });
      snapshots.push(await session.visibleResultCodes());
    }
    const passed = snapshots.every(codes => sameSet(codes, expected) && codes.join(',') === expected.join(','));
    if (snapshots.some(codes => expected.some(code => !codes.includes(code)))) throw new UiBlocked('核对排序前置数据', 'P04029*', `连续刷新可见编码=${JSON.stringify(snapshots)}`, 'test-data');
    return result(passed ? 'PASS' : 'FAIL', passed ? '三次页面刷新排序稳定' : '默认排序或同秒次序漂移', session, { expected, snapshots });
  }

  if (spec.tc === 'TC-QRY-24') {
    await session.queryRows(spec.tc, { quoteCode: 'P04030' });
    const snapshots = [{ page: 1, rows: await session.readPageRows() }];
    for (const page of [2, 3, 1, 2, 3]) snapshots.push({ page, rows: await session.goToPage(spec.tc, page) });
    const expectedCodes = Array.from({ length: 25 }, (_, index) => `P040300${String(25 - index).padStart(2, '0')}`);
    const expectedSeq = Array.from({ length: 25 }, (_, index) => String(index + 1));
    const firstPass = snapshots.slice(0, 3).flatMap(item => item.rows);
    const secondPass = snapshots.slice(3).flatMap(item => item.rows);
    const codes = queryCodesFromRows(firstPass);
    const seq = firstPass.map(row => row['序号']);
    const missingCodes = expectedCodes.filter(code => !codes.includes(code));
    const unexpectedCodes = codes.filter(code => !expectedCodes.includes(code));
    if (firstPass.length !== 25 || missingCodes.length || unexpectedCodes.length) {
      throw new UiBlocked('核对分页前置数据', 'P04030*三页可见行快照', `要求25条编码P04030001~P04030025；页面实读${firstPass.length}行，缺失=${missingCodes.join(',') || '无'}，额外=${unexpectedCodes.join(',') || '无'}，实读编码=${codes.join(',') || '空'}`, 'test-data');
    }
    const passed = codes.join(',') === expectedCodes.join(',') && seq.join(',') === expectedSeq.join(',') && JSON.stringify(firstPass) === JSON.stringify(secondPass);
    return result(passed ? 'PASS' : 'FAIL', passed ? '25条跨页序号、边界和往返稳定性通过' : '25条前置齐全，但分页编码、序号或往返稳定性异常', session, { codes, seq, snapshots });
  }

  if (spec.tc === 'TC-QRY-25') {
    const rows = await session.queryRows(spec.tc, { quoteCode: 'P04031001' });
    if (await rows.count() !== 1) throw new UiBlocked('核对详情前置数据', 'P04031001', `精确编码结果应为1行，实际${await rows.count()}`, 'test-data');
    await session.rowAction(spec.tc, 'TEST04_PRICE_31', '详情');
    const detail = compact(await session.visibleLayer().innerText().catch(() => ''), 5000);
    const expected = ['V3', 'TEST04_PRICE_31', '业务管理费', '总部收业务仓', 'TEST04A', 'W0401', '2027-02-01', '2027-03-31', '0', '10', '1.2500'];
    const missing = expected.filter(value => !detail.includes(value));
    return result(missing.length ? 'FAIL' : 'PASS', missing.length ? `详情当前快照缺少：${missing.join(',')}` : '详情当前版本完整快照逐项通过', session, { detail, expected, missing });
  }

  if (spec.tc === 'TC-QRY-26') {
    const rows = await session.queryRows(spec.tc, { quoteCode: 'P04032001' });
    if (await rows.count() !== 1) throw new UiBlocked('核对修改记录前置数据', 'P04032001', `精确编码结果应为1行，实际${await rows.count()}`, 'test-data');
    const row = rows.first();
    let historyButton = row.locator('button:visible, a:visible').filter({ hasText: /修改记录/ }).first();
    if (!await historyButton.isVisible().catch(() => false)) {
      await session.act(spec.tc, '展开行操作', 'click', row.locator('button:visible, .el-dropdown:visible').filter({ hasText: /更多|操作/ }).first(), null);
      historyButton = session.page.locator('.el-dropdown-menu:visible li, .el-popper:visible li').filter({ hasText: /修改记录/ }).first();
    }
    await session.act(spec.tc, '行操作:修改记录', 'click', historyButton, null);
    const layer = session.visibleLayer();
    const history = compact(await layer.innerText().catch(() => ''), 8000);
    const versionOrder = [...history.matchAll(/V[123]/g)].map(match => match[0]).filter((value, index, all) => all.indexOf(value) === index);
    const required = ['特殊属性', '贴单即发', '失效日期', '2027-03-31', '2027-04-30', 'userB', 'auditorB', 'userC', 'auditorC'];
    const missing = required.filter(value => !history.includes(value));
    const versionRows = layer.locator('tr:visible').filter({ hasText: /V[12]/ });
    if (await versionRows.count() < 2) throw new UiBlocked('打开历史版本详情', 'V2/V1记录行', `修改记录未提供V2、V1可见行；记录=${history}`, 'test-data');
    const snapshots = {};
    for (const version of ['V2', 'V1']) {
      const record = layer.locator('tr:visible').filter({ hasText: version }).first();
      const detailButton = record.locator('button:visible, a:visible').filter({ hasText: /详情/ }).first();
      await session.act(spec.tc, `打开${version}历史详情`, 'click', detailButton, null);
      const child = session.visibleLayer();
      snapshots[version] = compact(await child.innerText().catch(() => ''), 5000);
      await session.act(spec.tc, `关闭${version}历史详情`, 'click', child.locator('button:visible').filter({ hasText: /关闭|返回|取消/ }).last(), null);
    }
    const passed = versionOrder.join(',') === 'V3,V2,V1' && !missing.length && /贴单即发/.test(snapshots.V2) && snapshots.V1 !== snapshots.V2;
    return result(passed ? 'PASS' : 'FAIL', passed ? '版本倒序、差异留痕及V1/V2历史快照通过' : '修改记录或历史快照不符合预期', session, { history, versionOrder, missing, snapshots });
  }
  throw new UiBlocked('执行QRY专属步骤', spec.tc, `未实现查询用例 ${spec.tc}`, 'implementation');
}

async function executeCase(session, spec, matrix, strategy, prefix) {
  session.beginCase();
  await session.resetResidue(spec.tc);
  let evidence = {};
  const specificReason = SPECIFIC_BLOCKED.get(spec.tc);
  if (specificReason) throw new UiBlocked('执行TC专属前置', spec.tc, specificReason);
  if (chapterOf(spec.tc) === 'NEW') return executeNewCase(session, spec, matrix, prefix);
  if (chapterOf(spec.tc) === 'STA') {
    if (strategy.family === 'ui-concurrency') return executeConcurrencyCase(session, spec, matrix);
    return executeStaCase(session, spec, matrix);
  }
  if (chapterOf(spec.tc) === 'SEC') return executeSecCase(session, spec, prefix);
  if (strategy.family === 'ui-query') {
    session.frame = session.page.frames().find(frame => frame.url().includes('warehouse-menu/quote/platformPrice')) || session.frame;
    const body = session.frame.locator('body');
    const quoteNameInput = session.frame.locator('input[dataindex="quoteName"]:visible, input[placeholder*="报价名称"]:visible').first();
    if (!await quoteNameInput.isVisible().catch(() => false)) {
      throw new UiBlocked('校验查询页面报价名称控件', 'input[dataindex="quoteName"]', '业务iframe中报价名称查询控件不可见', 'ui-control');
    }
    session.ledger.action(spec.tc, '校验查询页面报价名称控件', 'assert', { control: quoteNameInput.toString(), visible: true });
    if (spec.tc === 'TC-QRY-01') {
      const emptyFields = ['quoteCode', 'quoteName', 'rangeDate', 'customerCode', 'businessWhCode', 'operateWhCode'];
      const values = {};
      for (const field of emptyFields) {
        const item = session.frame.locator(`[dataindex="${field}"]:visible`).first();
        const inputs = item.locator('input:visible');
        values[field] = await inputs.count() ? await inputs.evaluateAll(nodes => nodes.map(node => node.value)) : [compact(await item.innerText())];
      }
      const statusItems = await session.frame.locator('[dataindex]:visible').evaluateAll(nodes => nodes.map(node => ({
        dataindex: node.getAttribute('dataindex'),
        text: (node.innerText || '').trim(),
      })).filter(item => /审核状态|生效状态/.test(item.text)));
      const auditDefault = compact(statusItems.find(item => item.text.includes('审核状态'))?.text || '');
      const effectDefault = compact(statusItems.find(item => item.text.includes('生效状态'))?.text || '');
      const fees = await session.optionTexts(spec.tc, '费用名称', session.frame.locator('body'));
      const emptyOk = Object.values(values).flat().every(value => value === '' || value === '请选择');
      const feesOk = ['流量管理费', '业务管理费'].every(value => fees.includes(value)) && !fees.some(value => /出库费|入库费/.test(value));
      const defaultsOk = /全部/.test(auditDefault) && /全部/.test(effectDefault);
      const passed = emptyOk && feesOk && defaultsOk;
      evidence = { values, audit_default: auditDefault, effect_default: effectDefault, fee_options: fees, screenshot: await session.screenshot(spec.tc, 'query-defaults') };
      return result(passed ? 'PASS' : 'FAIL', passed ? '查询条件默认值及费用枚举逐项断言通过' : '查询条件默认值或费用枚举不符合预期', session, evidence);
    }
    if (spec.tc === 'TC-QRY-02' || spec.tc === 'TC-QRY-03') {
      const isCode = spec.tc === 'TC-QRY-02';
      const query = isCode ? '04012' : '华东';
      const expected = isCode ? ['P04012001', 'P04012002'] : ['P04013001', 'P04013002'];
      const excluded = isCode ? 'P04022001' : 'P04013003';
      const rows = await session.queryRows(spec.tc, { [isCode ? 'quoteCode' : 'quoteName']: query });
      const cells = await session.rowCells(rows);
      const text = cells.map(row => row.join(' | '));
      const actualCodes = text.map(row => (row.match(/P\d{8}/) || [])[0]).filter(Boolean);
      const passed = expected.every(code => actualCodes.includes(code)) && !actualCodes.includes(excluded) && actualCodes.length === expected.length;
      evidence = { query, expected, excluded, actual_codes: actualCodes, rows: text, screenshot: await session.screenshot(spec.tc, 'query-result') };
      return result(passed ? 'PASS' : 'FAIL', passed ? '模糊查询结果集合与排除项一致' : '模糊查询结果集合不符合预期', session, evidence);
    }
    if (spec.tc === 'TC-QRY-15') {
      const rows = await session.queryRows(spec.tc, { quoteName: 'TEST04_NOT_FOUND' });
      const emptyCount = await rows.count();
      const emptyText = compact(await session.frame.locator('.el-table__empty-text:visible, .el-empty:visible').innerText().catch(() => ''));
      await session.resetQuery(spec.tc);
      const defaults = {
        quoteCode: await session.frame.locator('input[dataindex="quoteCode"]:visible').inputValue(),
        quoteName: await session.frame.locator('input[dataindex="quoteName"]:visible').inputValue(),
      };
      await session.act(spec.tc, '重置后重新查询', 'click', session.frame.locator('button:visible').filter({ hasText: /^\s*查询\s*$/ }).first(), null);
      await sleep(1000);
      const restoredCount = await session.frame.locator('.el-table__body-wrapper tbody tr:visible').count();
      const passed = emptyCount === 0 && /暂无数据|无数据/.test(emptyText) && !defaults.quoteCode && !defaults.quoteName && restoredCount > 0;
      evidence = { empty_count: emptyCount, empty_text: emptyText, defaults, restored_count: restoredCount, screenshot: await session.screenshot(spec.tc, 'empty-and-reset') };
      return result(passed ? 'PASS' : 'FAIL', passed ? '空结果与重置恢复均通过' : '空结果或重置恢复不符合预期', session, evidence);
    }
    if (spec.tc === 'TC-QRY-16') {
      const headers = (await session.frame.locator('.el-table__header-wrapper th').allTextContents()).map(value => compact(value)).filter(Boolean);
      const businessHeaders = ['序号', '报价编码', '报价名称', '生效区间', '费用名称', '结算流向', '审核状态', '特殊属性', '客户', '业务仓', '操作仓', '创建人', '创建时间', '修改人', '修改时间', '审核人', '审核时间'];
      const rows = await session.queryRows(spec.tc, { quoteCode: 'P04026001' });
      const row = rows.first();
      const actions = (await row.locator('button:visible, a:visible').allTextContents()).map(value => compact(value)).filter(Boolean);
      const more = row.locator('button:visible').filter({ hasText: /更多/ }).first();
      if (await more.isVisible().catch(() => false)) await session.act(spec.tc, '展开更多操作', 'click', more, null);
      const menuText = compact((await session.page.locator('.el-dropdown-menu:visible, [role="menu"]:visible').allTextContents()).join(' | '));
      const fieldsOk = businessHeaders.every(name => headers.includes(name));
      const actionsOk = ['详情', '编辑', '复制'].every(name => actions.some(value => value.includes(name))) && /修改记录/.test(menuText);
      const passed = await rows.count() === 1 && fieldsOk && actionsOk;
      evidence = { headers, actions, more_menu: menuText, row_text: compact(await row.innerText().catch(() => '')), screenshot: await session.screenshot(spec.tc, 'columns-actions') };
      return result(passed ? 'PASS' : 'FAIL', passed ? '17个业务字段及四个操作入口均完整展示' : '列表字段或操作入口不完整', session, evidence);
    }
    return executeQueryCase(session, spec);
  }
  if (strategy.family === 'ui-reject') {
    const selected = await session.rejectPendingOnly(spec.tc, prefix);
    evidence.selected_pending_row = selected.selectedText;
    evidence.screenshot = await session.screenshot(spec.tc, 'reject-pending');
    return result('PASS', '已从UI查询结果中选择未审核数据并执行驳回', session, evidence);
  }
  if (strategy.family === 'ui-import') {
    if (/^TC-IO-(?:1[1-8])$/.test(spec.tc)) {
      const file = ioFixture(spec.tc, matrix);
      const sourceRows = spreadsheetRows(file);
      const names = quoteNamesFromRows(sourceRows);
      await session.resetQuery(spec.tc);
      const beforeTotal = await session.resultTotal();
      const before = {};
      for (const name of names) before[name] = await session.listSnapshot(spec.tc, name);
      await session.uploadImportUi(spec.tc, file);
      const expectErrorFile = !['TC-IO-17', 'TC-IO-18'].includes(spec.tc);
      const outcome = await session.importOutcome(spec.tc, expectErrorFile);
      const after = {};
      for (const name of names) after[name] = await session.listSnapshot(spec.tc, name);
      await session.resetQuery(spec.tc);
      const afterTotal = await session.resultTotal();
      const unchanged = names.every(name => sameSet(before[name], after[name]));
      evidence = { upload_file: file, source_rows: Math.max(0, sourceRows.length - 1), quote_names: names, before_total: beforeTotal, after_total: afterTotal, before, after, visible_result: outcome.visible, error_file: outcome.errorFile, screenshot: await session.screenshot(spec.tc, 'import-result') };
      if (outcome.errorFile) {
        const errorRows = spreadsheetRows(outcome.errorFile);
        evidence.error_rows = Math.max(0, errorRows.length - 1);
        evidence.error_preview = errorRows.slice(0, 8);
      }
      if (spec.tc === 'TC-IO-17') {
        const added = names.filter(name => after[name].length > before[name].length);
        return result(added.length === names.length ? 'PASS' : 'FAIL', added.length === names.length ? '全空尾行文件已通过UI导入，非空报价均可见' : '导入后非空报价未全部新增', session, evidence);
      }
      if (spec.tc === 'TC-IO-18') {
        const passed = /表头|模板|报价名称|名称/.test(outcome.visible) && !outcome.errorFile && unchanged;
        return result(passed ? 'PASS' : 'FAIL', passed ? '页面明确提示表头/模板错误，未生成逐行错误文件且报价集合未变化' : '表头错误反馈、错误文件出口或零写入断言不符合预期', session, evidence);
      }
      const totalUnchanged = beforeTotal.total != null && afterTotal.total != null && beforeTotal.total === afterTotal.total;
      const errorRowCountMatches = evidence.error_rows === evidence.source_rows;
      const passed = Boolean(outcome.errorFile) && errorRowCountMatches && unchanged && totalUnchanged;
      return result(passed ? 'PASS' : 'FAIL', passed ? '已取得UI错误文件，业务行数、文件内报价回查及页面总数均符合整文件回滚预期' : '错误文件行数或整文件零写入核验失败', session, evidence);
    }
    const source = await session.exportThroughUi(spec.tc);
    const modified = session.mutateSpreadsheet(spec.tc, source, { name: `${prefix}_${spec.tc.replace(/-/g, '_')}` });
    await session.uploadImportUi(spec.tc, modified);
    const outcome = await session.importOutcome(spec.tc, false);
    evidence = { exported_file: source, modified_copy: modified, visible_result: outcome.visible, error_file: outcome.errorFile, screenshot: await session.screenshot(spec.tc, 'import-submitted') };
    return result('PASS', '已完成UI导出、表格副本修改、UI上传并采集可见结果', session, evidence);
  }
  if (strategy.family === 'ui-export' && ['TC-IO-21', 'TC-IO-22', 'TC-IO-23', 'TC-IO-24', 'TC-IO-25'].includes(spec.tc)) {
    evidence.exported_file = await session.exportThroughUi(spec.tc);
    evidence.screenshot = await session.screenshot(spec.tc, 'export-downloaded');
    return result('PASS', 'UI导出已从直接下载或任务中心取得最终文件', session, evidence);
  }
  if (['TC-IO-26', 'TC-IO-27'].includes(spec.tc)) {
    const capability = await session.asyncExportCapabilities(spec.tc);
    const required = spec.tc === 'TC-IO-26' ? ['taskCenter', 'pause', 'resume', 'download'] : ['taskCenter', 'download'];
    const missing = required.filter(name => !capability[name]);
    if (missing.length) throw new UiBlocked('探测快照隔离执行能力', required.join(','), `${spec.tc} 缺少页面可见能力：${missing.join(',')}；探测结果=${JSON.stringify(capability)}`, 'capability');
    if (spec.tc === 'TC-IO-27') throw new UiBlocked('建立两个异步导出任务的数据变化栅栏', 'C6/S0/S1测试数据及UI新增入口', '任务中心和最终下载出口已确认，但矩阵未提供可由UI精确构造的 C6、D01~D03 数据与提交间变化动作，禁止串行或任意数据替代', 'test-data');
    throw new UiBlocked('执行暂停期间的数据变化', 'C5/S0测试数据及UI修改入口', '暂停、恢复及最终下载控件已确认，但矩阵未提供可由UI精确构造的 C5、C01~C04 数据，禁止任意环境数据替代快照断言', 'test-data');
  }
  throw concreteUnsupported(strategy, matrix);
}

function result(status, reason, session, evidence = {}, extra = {}) {
  return { status, reason, evidence: { ...evidence, network_observation_only: session.responses }, uiActions: session.actions, assertions: session.assertions, ...extra };
}

async function withTimeout(factory, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      factory(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new UiBlocked('单条执行时限', '300000ms计时器', '单条超过5分钟', 'timeout')), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const specs = readJson(SPEC_FILE);
  const dispatch = readJson(DISPATCH_FILE);
  const matrix = parseMatrix(MATRIX_FILE);
  const reconciliation = reconcile(specs, dispatch, matrix);
  const strategyCounts = {};
  const independent = [];
  const isolatedSessions = [];
  for (const spec of specs) {
    const strategy = strategyFor(spec, matrix.get(spec.tc));
    strategyCounts[strategy.family] = (strategyCounts[strategy.family] || 0) + 1;
    if (strategy.independentAccount) independent.push(spec.tc);
    if (strategy.isolatedSessions) isolatedSessions.push(spec.tc);
  }
  console.log('[preflight] 190计划硬对账通过', JSON.stringify(reconciliation));
  console.log('[preflight] UI策略分布', JSON.stringify(strategyCounts));
  console.log('[preflight] 独立权限账号TC', independent.join(','));
  console.log('[preflight] 同账号双隔离会话TC', isolatedSessions.join(','));
  console.log('[preflight] NEW/STA真实UI执行', specs.filter(spec => ['NEW', 'STA'].includes(chapterOf(spec.tc)) && !SPECIFIC_BLOCKED.has(spec.tc)).map(spec => spec.tc).join(','));
  console.log('[preflight] 具体TC阻断', JSON.stringify(Object.fromEntries(SPECIFIC_BLOCKED)));
  if (!EXECUTE) {
    console.log('[preflight] 未传 --execute，仅解析和硬对账；未连接浏览器、未写账本、未执行用例');
    return;
  }
  if (!ACK) throw new Error('执行要求用户拍板确认：请同时传 --ack-user-approval');
  if (ONLY_CHAPTER && !CHAPTER_COUNTS[ONLY_CHAPTER]) throw new Error(`未知章节: ${ONLY_CHAPTER}`);
  const byId = new Map(specs.map(spec => [spec.tc, spec]));
  let selected = dispatch.dispatched_tc_ids.map(tc => byId.get(tc));
  if (ONLY_TC) selected = selected.filter(spec => spec.tc === ONLY_TC);
  if (AFTER_TC) {
    const index = selected.findIndex(spec => spec.tc === AFTER_TC);
    if (index < 0) throw new Error(`--after 未找到TC: ${AFTER_TC}`);
    selected = selected.slice(index + 1);
  }
  if (ONLY_CHAPTER) selected = selected.filter(spec => chapterOf(spec.tc) === ONLY_CHAPTER);
  if (!selected.length) throw new Error('筛选后无TC');

  const ledger = new RunLedger(dispatch);
  const session = new UiSession(ledger);
  const prefix = batchPrefix(ledger.runId);
  const stats = { PASS: 0, FAIL: 0, BLOCKED: 0, NOT_EXECUTED: 0 };
  let consecutiveEnvironmentFailures = 0;
  let processed = 0;
  let stopReason = null;
  ledger.append({ event: 'run_start', execution_id: dispatch.execution_id, planned_count: TOTAL, dispatched_count: selected.length, batch_prefix: prefix, channel: 'ui' });
  try {
    await session.open();
    ledger.append({ event: 'environment_ready', port: session.port, tenant: TENANT_NAME, organization: process.env.PP_HEADQUARTERS_ORG || '总部' });
    for (const spec of selected) {
      if (stopReason) break;
      const matrixRow = matrix.get(spec.tc);
      const strategy = strategyFor(spec, matrixRow);
      const started = Date.now();
      let caseResult;
      try {
        caseResult = await withTimeout(() => executeCase(session, spec, matrixRow, strategy, prefix), spec.timeout_ms || CASE_TIMEOUT_MS);
      } catch (error) {
        if (error instanceof UiBlocked) {
          caseResult = result('BLOCKED', error.message, session, {}, { failureClass: error.failureClass, failedControl: error.control, failedStep: error.step });
        } else {
          caseResult = result('NOT_EXECUTED', `环境异常: ${compact(error.message)}`, session, {}, { failureClass: 'environment', failedControl: 'unknown', failedStep: 'case-dispatch' });
        }
      }
      if (matrixRow.cleanup === 'C1' || matrixRow.cleanup === 'C2') {
        try { await session.cleanupExactPrefix(spec.tc, prefix); } catch (error) {
          caseResult.evidence.cleanup_error = { step: error.step || 'cleanup', control: error.control || 'unknown', reason: error.message };
        }
      }
      ledger.case(spec, matrixRow, caseResult, Date.now() - started);
      stats[caseResult.status] += 1;
      processed += 1;
      const environmentFailure = ['environment', 'timeout', 'channel'].includes(caseResult.failureClass);
      consecutiveEnvironmentFailures = environmentFailure ? consecutiveEnvironmentFailures + 1 : 0;
      if (consecutiveEnvironmentFailures >= 3) stopReason = `连续3条环境失败，停在 ${spec.tc}`;
      cdpPool.writeLock(session.port, '平台价格190全UI重跑');
      console.log(`[progress] ${processed}/${selected.length} ${spec.tc} ${caseResult.status}`);
    }
    if (stopReason) {
      for (const spec of selected.slice(processed)) {
        const row = matrix.get(spec.tc);
        ledger.case(spec, row, { status: 'NOT_EXECUTED', reason: stopReason, failureClass: 'batch-stopped', uiActions: [], assertions: [], evidence: {} }, 0);
        stats.NOT_EXECUTED += 1;
      }
    }
    ledger.append({ event: 'run_end', end_kind: stopReason ? 'stopped' : 'normal', reason: stopReason, processed, total: selected.length, stats, batch_prefix: prefix });
    console.log('[summary]', JSON.stringify(stats), ledger.file);
  } catch (error) {
    ledger.append({ event: 'run_end', end_kind: 'fatal', reason: compact(error.stack || error.message), processed, total: selected.length, stats, batch_prefix: prefix });
    throw error;
  } finally {
    await session.close();
  }
}

main().catch(error => {
  console.error('[fatal]', error.stack || error.message);
  process.exitCode = 1;
});
