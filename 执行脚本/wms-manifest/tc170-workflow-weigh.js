/**
 * TC-MF-00-06：作业流程「称重」节点未启用（B2C出库，应与 TOB 一致）
 *
 * ★ 用户定案（2026-12-21 原话）
 *   「toc流程和再作业流程菜单里面配置的
 *     如当前货主：北京测试货主2号
 *     流程类型：B2C出库
 *     这个流程和tob是一样的，若目前有变动你可以加一条用例在作业流程给他改回去」
 *
 * ★ 为什么必须有这条
 *   称重节点一旦点亮，TOC 复核提交后包裹不会直接到 900，而是停在 650（待称重），
 *   与「TOC 链路终点 = 包裹 900 + 订单 900」的既有口径冲突 → MF-13-07 恒红。
 *   2026-12-18 09:01:59 作业流程重新发布（91003 → 91056）时 weight 被打开，
 *   直接导致 12-19 起 MF-13-07 的 TOC-18/TOC-19 失败。
 *   把配置改回去，是这个缺陷的**根治手段**；只在脚本里判 skipped 只是止血。
 *
 * ★ 默认只读
 *   不带 --fix 只核对并输出当前状态，不改任何配置。
 *   带 --fix 才走页面把「称重」关掉，改完必定回读复验。
 *
 * ★ 「选择流程节点」是 li 步骤条，不是 switch（2026-12-21 实测）
 *   DOM：`ul.process-component > li`，7 个 li 依次是
 *        预处理 / 波次 / 拣货 / 复核 / 打包 / 称重 / 发运
 *   点亮判定：`class` 含 `active`（青底 rgb(0,190,190)）；
 *            未点亮 `class` 为空（灰底 rgb(204,204,204)）
 *   ⚠️ 踩过的坑：曾按 `.ant-switch / input[type=checkbox]` 找控件，
 *      一个都找不到 → 误判「称重本来就未启用」→ 直接点保存 →
 *      白白重建了一版流程（91056→91057）却什么都没改。
 *      所以现在必须**先断言找到了 li，再读 active**，找不到就抛错。
 *
 * 用法：
 *   node tc170-workflow-weigh.js              # 只读核对
 *   node tc170-workflow-weigh.js --fix        # 核对 + 改回 + 复验
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
// ★ 产物必须落 automation/reports（与 box-recon-final / plan-export-compare 等分析脚本一致）。
//   踩过的坑（2026-12-21）：原写 '../../reports/' = 项目根 reports，
//   而 run-manifest 的 analyzeVerdict 读的是 E2E/../reports = automation/reports，
//   两边差一层 → 执行器报「未找到分析产物 tc170-workflow-weigh.json」→ 判 ERROR。
const OUT = path.resolve(__dirname, '../reports/tc170-workflow-weigh.json');

const OWNER_NAME = '北京测试货主2号';
const OWNER_ID = 64029;
const WAREHOUSE_ID = 57009;
const FLOW_TYPE = 1;            // 1 = B2C出库（贴单即发）
const FLOW_TYPE_LABEL = 'B2C出库';
const URL_WORKFLOW = 'https://platform-main.test.ztoeco.com/#/ofc/warehouse/management/policyConfiguration/workProcess';

const FIX = process.argv.includes('--fix');

/* ───────── 只读 DB 访问（不依赖浏览器） ───────── */
function sql(query, db) {
  try {
    const p = path.resolve(__dirname, 'sql.js');
    const out = execFileSync(process.execPath, [p, query, db || 'ztocc_ofc_base_1'], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
    return out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  } catch (e) {
    return [];
  }
}

/** 取该货主当前生效流程（snapshot=0）+ 全部节点配置 */
function readActiveFlow() {
  const flows = sql(
    `SELECT id,owner_id,flow_type,flow_name,snapshot,status,create_time,update_time
     FROM work_flow
     WHERE deleted=0 AND warehouse_id=${WAREHOUSE_ID} AND owner_id=${OWNER_ID}
       AND flow_type=${FLOW_TYPE} AND snapshot=0 AND status=1
     ORDER BY id DESC`,
  );
  if (!flows.length) return { flow: null, nodes: [], nodeMap: {} };
  const flow = flows[0];
  const nodes = sql(
    `SELECT node_seq,node_code,node_name,available
     FROM work_flow_node
     WHERE deleted=0 AND work_flow_id=${flow.id} ORDER BY node_seq`,
  );
  const nodeMap = {};
  nodes.forEach((n) => { nodeMap[n.node_code] = Number(n.available); });
  return { flows, flow, nodes, nodeMap };
}

/** 历史版本对比：看这批流程各版本的 check/pack/weigh 取值 */
function readVersionHistory() {
  return sql(
    `SELECT w.id, w.snapshot, w.create_time,
            MAX(CASE WHEN n.node_code='check' THEN n.available END) AS chk,
            MAX(CASE WHEN n.node_code='pack'  THEN n.available END) AS pk,
            MAX(CASE WHEN n.node_code='weigh' THEN n.available END) AS wg,
            MAX(CASE WHEN n.node_code='shipped' THEN n.available END) AS shp
     FROM work_flow w
     LEFT JOIN work_flow_node n ON n.work_flow_id=w.id AND n.deleted=0
     WHERE w.deleted=0 AND w.warehouse_id=${WAREHOUSE_ID} AND w.owner_id=${OWNER_ID}
       AND w.flow_type=${FLOW_TYPE} AND w.create_time > '2026-11-01'
     GROUP BY w.id, w.snapshot, w.create_time
     ORDER BY w.create_time`,
  );
}

/** 该流程下包裹的状态分布 —— 用于证明「称重开 / 包裹停 650」的对应关系 */
function readPackageStats(flowId) {
  return sql(
    `SELECT status, COUNT(*) n FROM shipment_package
     WHERE deleted=0 AND work_flow_id=${flowId} GROUP BY status ORDER BY status`,
    'ztocc_ofc_inside_1',
  );
}

/** TOB 侧流程节点的称重值，用于「与 TOB 一致」的对照 */
function readTobWeigh() {
  return sql(
    `SELECT w.id,w.flow_type,w.flow_name,n.node_code,n.available
     FROM work_flow w JOIN work_flow_node n ON n.work_flow_id=w.id AND n.deleted=0
     WHERE w.deleted=0 AND w.warehouse_id=${WAREHOUSE_ID} AND w.owner_id=${OWNER_ID}
       AND w.flow_type=3 AND w.snapshot=0 AND n.node_code IN ('check','weigh')
     ORDER BY w.id,n.node_seq`,
  );
}

/* ───────── 页面改配置（仅 --fix 时执行） ───────── */
async function fixByUi(out, log) {
  const { getPage, closeBrowser, gotoMenu } = require(path.join(LIB, 'session'));
  const ui = require(path.join(LIB, 'ui'));

  const page = await getPage();
  try {
    // 直接走路由，避免菜单结构变动导致进不去
    await page.goto(URL_WORKFLOW, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3200);
    await page.keyboard.press('Escape').catch(() => {});
    out.pageUrl = page.url();
    log(`页面 URL = ${out.pageUrl}`);
    if (/\/login/.test(out.pageUrl)) throw new Error('登录态失效，无法操作页面');

    // 筛货主 + 流程类型
    const r1 = await ui.pickSelect(page, page, '货主', OWNER_NAME).catch((e) => ({ ok: false, err: e.message }));
    out.pickOwner = r1;
    log(`货主选择 = ${JSON.stringify(r1)}`);
    const r2 = await ui.pickSelect(page, page, '流程类型', FLOW_TYPE_LABEL).catch((e) => ({ ok: false, err: e.message }));
    out.pickFlowType = r2;
    log(`流程类型选择 = ${JSON.stringify(r2)}`);

    await ui.clickQuery(page);
    await page.waitForTimeout(3000);

    const rows = await ui.rowTexts(page);
    out.uiRows = rows.map((r) => r.text);
    log(`查询结果 ${rows.length} 行:`);
    rows.forEach((r) => log('  ' + r.text));

    if (!rows.length) throw new Error('页面上查不到该货主 B2C出库 流程');

    // 找到该行并点编辑
    const target = page.locator('tbody tr').filter({ hasText: OWNER_NAME }).first();
    const row = (await target.count()) ? target : page.locator('tbody tr').first();
    const editBtn = row.locator('button, a').filter({ hasText: /编\s*辑|修\s*改/ }).first();
    if (!await editBtn.count()) throw new Error('该行没有「编辑」按钮');
    await editBtn.click();
    await page.waitForTimeout(2500);

    const modal = page.locator('.ant-modal:visible, .ant-drawer:visible').last();
    if (!await modal.count()) throw new Error('编辑页未打开');
    out.modalText = (await modal.innerText().catch(() => '')).slice(0, 2000);
    log('编辑页已打开');

    // 定位「称重」li 并读点亮状态
    //   结构：ul.process-component > li（7 个，按固定顺序）
    //   点亮 = class 含 active（青底）；未点亮 = class 为空（灰底）
    const nodes = modal.locator('ul.process-component li');
    const nodeCount = await nodes.count();
    out.nodeCount = nodeCount;
    if (!nodeCount) {
      // 兜底：万一 ul 的 class 改名，用「7 个连续节点文案」的父 ul 找
      const alt = modal.locator('ul').filter({ hasText: /预处理/ }).filter({ hasText: /发运/ }).first();
      if (!await alt.count()) throw new Error('编辑页未找到「选择流程节点」步骤条（ul.process-component 不存在）');
      out.nodeFallbackUsed = true;
      out.nodeTexts = (await alt.locator('li').allInnerTexts()).map((s) => s.trim());
    } else {
      out.nodeTexts = (await nodes.allInnerTexts()).map((s) => s.trim());
    }
    log(`节点步骤条 ${out.nodeTexts.length} 个：${out.nodeTexts.join(' / ')}`);

    const weighIdx = out.nodeTexts.findIndex((t) => /^称\s*重$/.test(t));
    if (weighIdx < 0) throw new Error(`步骤条里没有「称重」节点，实际节点=${JSON.stringify(out.nodeTexts)}`);
    out.weighIndex = weighIdx;

    const readLit = (i) => nodes.nth(i).evaluate((el) => ({
      lit: el.classList.contains('active'),
      cls: el.className,
      bg: getComputedStyle(el).backgroundColor,
    }));

    const beforeLit = await readLit(weighIdx);
    out.weighSwitcherBefore = beforeLit;
    // 全节点状态一起记，便于对照「只有称重变了」
    out.nodesBefore = [];
    for (let i = 0; i < out.nodeTexts.length; i++) {
      const s = await readLit(i);
      out.nodesBefore.push({ name: out.nodeTexts[i], lit: s.lit, bg: s.bg });
      log(`  [改前] ${out.nodeTexts[i]} = ${s.lit ? '点亮' : '未点亮'} (${s.bg})`);
    }

    if (beforeLit.lit === true) {
      log('称重当前已点亮 → 点击关闭');
      await nodes.nth(weighIdx).click({ timeout: 8000 });
      await page.waitForTimeout(900);
      const afterClick = await readLit(weighIdx);
      out.weighSwitcherAfterClick = afterClick;
      log(`称重开关（点击后）= ${afterClick.lit ? '点亮' : '未点亮'} (${afterClick.bg})`);
      if (afterClick.lit === true) {
        throw new Error('点击「称重」节点后仍未取消点亮，页面可能拦截或组件需其它交互方式');
      }
    } else {
      log('称重本来就未点亮 → 无需改动，**不点保存**（避免白重建版本）');
      out.noChangeNeeded = true;
      // 直接关闭编辑页，不保存
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(600);
      return false;
    }

    // 保存
    const saveBtn = modal.locator('button').filter({ hasText: /保\s*存|确\s*定|提\s*交/ }).first();
    if (!await saveBtn.count()) throw new Error('编辑页未找到保存按钮');
    await saveBtn.click();
    await page.waitForTimeout(3500);

    const toasts = await ui.readToasts(page).catch(() => []);
    out.saveToasts = toasts;
    log(`保存提示 = ${JSON.stringify(toasts)}`);
    await ui.shot(page, 'tc170-workflow-weigh').catch(() => '');
    return true;
  } finally {
    await closeBrowser().catch(() => {});
  }
}

/* ───────── 主流程 ───────── */
(async () => {
  const out = { at: new Date().toISOString(), fix: FIX, asserts: [], logs: [], history: [], tob: [] };
  const log = (s) => { out.logs.push(s); console.log(s); };
  const push = (id, desc, pass, actual, extra) => {
    out.asserts.push({ id, desc, pass: !!pass, actual, ...(extra || {}) });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id} ${desc}\n      ${actual}`);
  };

  console.log(`\n=== TC-MF-00-06 作业流程称重节点核对（模式=${FIX ? '核对+改回' : '只读'}）===\n`);

  /* W-1 生效流程存在且唯一 */
  const before = readActiveFlow();
  out.activeBefore = { flowId: before.flow && before.flow.id, nodeMap: before.nodeMap };
  const flowCount = (before.flows || []).length;
  push('W-1', `货主 ${OWNER_NAME}(${OWNER_ID}) 在仓库 ${WAREHOUSE_ID} 有且仅有 1 条生效 ${FLOW_TYPE_LABEL} 流程`,
    flowCount === 1,
    flowCount === 1
      ? `flow_id=${before.flow.id} name=${before.flow.flow_name} snapshot=0`
      : `命中 ${flowCount} 条生效流程：${(before.flows || []).map((f) => f.id).join(',')} —— 多生效会导致下单锁定不确定`);

  if (!before.flow) {
    push('W-2', '可读取流程节点配置', false, '未取到生效流程，后续断言无法执行');
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
    console.log('\nOUT=' + OUT);
    process.exit(0);
  }

  /* W-2 节点配置可读且齐全 */
  const need = ['pretreat', 'wave', 'picking', 'check', 'pack', 'weigh', 'shipped'];
  const missing = need.filter((k) => !(k in before.nodeMap));
  push('W-2', '7 个标准节点齐全',
    missing.length === 0,
    missing.length === 0
      ? need.map((k) => `${k}=${before.nodeMap[k]}`).join(' ')
      : `缺节点：${missing.join(',')}`);

  /* W-3 与 TOB 一致：TOB 侧称重应为 0（作为对照基准） */
  const tob = readTobWeigh();
  out.tob = tob;
  const tobWeigh = tob.filter((x) => x.node_code === 'weigh').map((x) => Number(x.available));
  push('W-3', 'TOB 侧（flow_type=3）称重节点未启用，可作为一致性基准',
    tobWeigh.length > 0 && tobWeigh.every((v) => v === 0),
    tobWeigh.length
      ? `TOB 流程称重值=${JSON.stringify(tobWeigh)}（${tob.filter((x) => x.node_code === 'weigh').map((x) => x.flow_name).join(' / ')}）`
      : '未取到 TOB 流程称重配置',
    tobWeigh.length && tobWeigh.every((v) => v === 0) ? {} : { skipped: true });

  /* W-4 版本历史（只记录，不判定） */
  out.history = readVersionHistory();
  log('\n版本历史（复核/打包/称重/发运）：');
  out.history.forEach((h) => {
    log(`  ${h.id} snapshot=${h.snapshot} ${h.create_time}  check=${h.chk} pack=${h.pk} weigh=${h.wg} shipped=${h.shp}`);
  });

  /* W-5 执行改回（仅 --fix） */
  const weighBefore = before.nodeMap.weigh;
  let fixState = 'skipped';   // 'changed' 改了 | 'nochange' 本来就没开 | 'failed' 改失败 | 'skipped' 没进 fix 分支
  if (FIX && weighBefore === 1) {
    log('\n--- 称重已启用，开始改回 ---');
    try {
      const did = await fixByUi(out, log);
      fixState = did === false ? 'nochange' : 'changed';
    } catch (e) {
      fixState = 'failed';
      out.fixError = e.message;
      log(`改回失败：${e.message}`);
    }
    // 页面可能重建版本，等库落定
    await new Promise((r) => setTimeout(r, 4000));
  }

  /* W-6 改后回读（核心断言） */
  const after = readActiveFlow();
  out.activeAfter = { flowId: after.flow && after.flow.id, nodeMap: after.nodeMap };
  const weighAfter = after.nodeMap.weigh;

  if (FIX) {
    push('W-6', `称重节点改回为 0 并落库（${FLOW_TYPE_LABEL}）`,
      weighAfter === 0,
      `改前 flow_id=${before.flow.id} weigh=${weighBefore} → 改后 flow_id=${after.flow ? after.flow.id : '-'} weigh=${weighAfter}`
      + `（fixState=${fixState}）`
      + (after.flow && after.flow.id !== before.flow.id
        ? `（版本重建：${before.flow.id} → ${after.flow.id}，属页面保存的正常语义）`
        : '（版本未变）')
      + (fixState === 'failed' ? ` | 页面操作异常：${out.fixError}` : '')
      + (fixState === 'nochange' ? ' | 页面读到的称重节点本已未点亮，与库不一致，需人工确认' : ''));
  } else {
    push('W-6', `称重节点当前应为 0（与 TOB 一致）`,
      weighAfter === 0,
      weighAfter === 0
        ? `flow_id=${after.flow ? after.flow.id : '-'} weigh=0，符合预期`
        : `flow_id=${after.flow ? after.flow.id : '-'} weigh=${weighAfter} —— 已启用，需改回（脚本加 --fix 执行）\n`
          + `  影响：TOC 复核后包裹会停在 650（待称重），MF-13-07 无法到达 900`);
  }

  /* W-7 其余关键节点不应被连带改动 */
  const expectMap = { pretreat: 1, wave: 1, picking: 1, check: 1, pack: 0, shipped: 1 };
  const drift = Object.entries(expectMap).filter(([k, v]) => after.nodeMap[k] !== v);
  push('W-7', '其余关键节点未被连带改动（预处理/波次/拣货/复核=1，打包=0，发运=1）',
    drift.length === 0,
    drift.length === 0
      ? Object.keys(expectMap).map((k) => `${k}=${after.nodeMap[k]}`).join(' ')
      : `偏离：${drift.map(([k, v]) => `${k} 期望${v} 实为${after.nodeMap[k]}`).join('；')}`);

  /* W-8 包裹状态分布作为佐证（只记录） */
  const pkg = readPackageStats(after.flow.id);
  out.packageStats = pkg;
  log('\n当前生效流程下包裹状态分布：' + (pkg.length ? pkg.map((p) => `${p.status}×${p.n}`).join(' ') : '无'));
  const p650 = (pkg.find((p) => Number(p.status) === 650) || {}).n || 0;
  out.pkg650 = p650;
  if (weighAfter === 0 && p650 > 0) {
    log(`  注：仍有 ${p650} 条历史包裹停在 650 —— 属「配置变更只对新数据生效」，在途包裹按原流程走完，不判失败`);
  }

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  const passed = out.asserts.filter((a) => a.pass && !a.skipped).length;
  const total = out.asserts.filter((a) => !a.skipped).length;
  console.log(`\n=== 结果 ${passed}/${total} 通过 ===`);
  console.log('OUT=' + OUT);
  process.exit(0);
})().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(2);
});
