/**
 * TC_166：B2B 拣货完成后，状态流向由「订单锁定的作业流程」节点点亮情况决定
 *
 * ★ 业务规则（用户 2026-12-12 口述原话）
 *   「正常走 B2B 拣货，拣货完成订单状态就会变成待发运，或者出库完成。
 *     待发运或出库完成这些是根据作业流程选择对应节点点亮后数据才会走到对应流程，
 *     只针对修改流程后生成的数据生效新规则，修改前的规则历史订单正常走原来订单锁定的作业流程。
 *     如点亮了交接发运，B2B 拣货完成后状态就会变成待发货，需要点击出库计划页面交接发运，
 *     该订单状态就会变成出库完成；若没有点亮交接发运，但是点亮了出库，拣货完成，
 *     订单状态直接变成出库完成。」
 *
 * ★ 关键口径：节点点亮是**下单时快照**（shipment_plan.work_flow_id），
 *   改流程配置只影响之后新建的订单，历史订单继续走它锁定的那一份。
 *   → 因此本用例必须在**下单前**确认流程节点配置，并把 work_flow_id 记入证据。
 *
 * ★ 实测到的真实命中关系（2026-12-13 直查）
 *   货主「北京测试货主2号」(64029) + flow_type=3(B2B出库) 精确命中：
 *     91051  周汉修231    check=1  weigh=0  shipping=0  shipped=1
 *   该 owner_id 为 0 的通用兜底流程：
 *     91024  11115511     check=0  weigh=0  shipping=1  shipped=1
 *
 *   ⚠️ 91051 点亮了「复核」、**未点亮**「交接发运」→ 按节点语义：
 *      拣货完成 → 待复核（先卡在复核）→ 复核完成 → 跳过交接发运 → 直接出库完成
 *   这与用户描述的「场景 B」不完全等价：场景 B 是复核节点也关闭的情形。
 *   本脚本因此**不预设结论**，只把「实际落到的状态 + 该单锁定的节点配置」并列输出，
 *   由人判断属于哪种场景。
 */
const path = require('path');
const fs = require('fs');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser, gotoMenu } = require(path.join(LIB, 'session'));
const order = require(path.join(LIB, 'order'));
const wave = require(path.join(LIB, 'wave'));
const ui = require(path.join(LIB, 'ui'));
const env = require(path.join(LIB, 'env'));
const { execFileSync } = require('child_process');

const OUT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports/tc166-workflow-status.json';
const SKU = 'SKU2405080001001';
const OWNER = '北京测试货主2号';
const RULE = '卢传奇波次规则-标准';

const ts = () => String(Date.now()).slice(-8);

/** 直查库：拿计划单的锁定流程 + 该流程的节点配置 */
function dbQuery(sql, db) {
  try {
    const p = path.resolve(__dirname, 'sql.js');
    const out = execFileSync(process.execPath, [p, sql, db || 'ztocc_ofc_inside_1'], { encoding: 'utf8' });
    return out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  } catch (e) { return []; }
}

(async () => {
  const page = await getPage();
  const out = { at: new Date().toISOString(), asserts: [], steps: [], logs: [] };
  const push = (id, d, pass, actual) => {
    out.asserts.push({ id, desc: d, pass: !!pass, actual });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id} ${d}\n      ${actual}`);
  };
  const log = (s) => { out.logs.push(s); console.log(s); };

  const reset = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.goto(env.loadConfig().baseUrl + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    await page.waitForLoadState('networkidle').catch(() => {});
  };

  // ── 1. 下单 ────────────────────────────────────────────
  await reset();
  const orderNo = 'FLOW' + ts();
  const o = await order.createOrder(page, { orderNo, sku: SKU, reqQty: '11', owner: OWNER });
  log(`下单 ${orderNo} 状态=${o.status} 提示=${JSON.stringify(o.toasts)}`);
  if (o.status !== 'SAVED') throw new Error('下单失败: ' + JSON.stringify(o.toasts));

  // ── 2. 取锁定流程与节点配置 ─────────────────────────────
  const planRows = dbQuery(
    `SELECT id,code,shipment_order_code,status,work_flow_id,allocation_mode_code `
    + `FROM shipment_plan WHERE shipment_order_code='${orderNo}'`
  );
  if (!planRows.length) throw new Error('未查到出库计划: ' + orderNo);
  const plan = planRows[0];
  out.plan = plan;
  log(`计划 ${plan.code} status=${plan.status} 锁定流程=${plan.work_flow_id}`);

  const flowRows = dbQuery(
    `SELECT id,flow_name,warehouse_id,owner_id,flow_type,status,order_type_code `
    + `FROM work_flow WHERE id=${plan.work_flow_id}`, 'ztocc_ofc_base_1'
  );
  out.workFlow = flowRows[0] || null;

  const nodeRows = dbQuery(
    `SELECT node_code,node_name,node_seq,available FROM work_flow_node `
    + `WHERE work_flow_id=${plan.work_flow_id} AND deleted=0 ORDER BY node_seq`, 'ztocc_ofc_base_1'
  );
  out.nodes = nodeRows;
  const nodeMap = {};
  nodeRows.forEach((n) => { nodeMap[n.node_code] = n.available; });
  log('节点配置: ' + nodeRows.map((n) => `${n.node_name}=${n.available}`).join(' '));

  push('TC166-0', '订单已锁定作业流程且节点配置可读',
    !!plan.work_flow_id && nodeRows.length > 0,
    `work_flow_id=${plan.work_flow_id} (${out.workFlow && out.workFlow.flow_name}) `
    + `节点: ${nodeRows.map((n) => `${n.node_name}=${n.available}`).join(' ')}`);

  // ── 3. 创建波次 ────────────────────────────────────────
  const w = await wave.createWave(page, orderNo, RULE);
  out.createWave = w;
  log(`创建波次 status=${w.status} 波次号=${w.waveNo || '-'}`);
  if (w.status !== 'CREATED') throw new Error('创建波次失败: ' + JSON.stringify(w));
  const waveNo = w.waveNo;
  push('TC166-1', '创建波次成功', !!waveNo, `波次号=${waveNo}`);

  // ── 4. 释放波次（生成拣货任务）─────────────────────────
  const rel = await wave.releaseWave(page, waveNo);
  out.release = rel;
  log(`释放波次 status=${rel.status}`);
  if (rel.status !== 'RELEASED' && rel.status !== 'ALREADY_RELEASED') {
    throw new Error('释放波次失败: ' + JSON.stringify(rel));
  }

  // ── 5. B2B 拣货完成任务 ────────────────────────────────
  const pick = await wave.finishPick(page, waveNo, {});
  out.finishPick = pick;
  log(`拣货完成 status=${pick.status} 完成 ${pick.doneCount}/${pick.totalCount}`);
  if (pick.status === 'NO_TASK') throw new Error('未生成拣货任务，波次可能未真正释放');

  // ── 6. 回查出库计划状态 ────────────────────────────────
  await page.waitForTimeout(3000);
  const planAfter = dbQuery(
    `SELECT code,shipment_order_code,status,work_flow_id FROM shipment_plan `
    + `WHERE shipment_order_code='${orderNo}'`
  )[0] || {};
  out.planAfter = planAfter;

  // 两套状态码不能混用：出库计划 400=待复核 800=待发运 900=出库完成
  const PLAN_STATUS = {
    100: '待预处理', 150: '预处理中', 200: '待处理', 250: '波次中', 300: '待拣货',
    350: '拣货中', 400: '待复核', 450: '复核中', 700: '作废', 800: '待发运', 900: '出库完成',
  };
  out.planStatusName = PLAN_STATUS[planAfter.status] || String(planAfter.status);
  log(`拣货后出库计划状态 = ${planAfter.status} (${out.planStatusName})`);

  // 页面侧同步读一次，避免只信库
  const p2 = await order.queryPlan(page, orderNo);
  out.planPageMode = p2.planMode;
  out.planPageStatus = p2.statusText;
  out.planPageRow = (p2.rows.find((r) => r.text.includes(orderNo)) || {}).text || '';
  log(`页面显示状态 = ${p2.statusText} / 配货模式 = ${p2.planMode}`);

  // ── 7. 按节点配置推导期望状态 ──────────────────────────
  // 拣货完成后的下一节点：check > weigh > shipping > shipped，取第一个点亮的
  const afterPickOrder = ['check', 'weigh', 'shipping', 'shipped'];
  const nextNode = afterPickOrder.find((c) => nodeMap[c] === 1) || '';
  const NODE_TO_STATUS = { check: '待复核', weigh: '待称重', shipping: '待发运', shipped: '出库完成' };
  out.nextNode = nextNode;
  out.expectedAfterPick = NODE_TO_STATUS[nextNode] || '未知';

  out.asserts.push({
    id: 'TC166-2',
    desc: `拣货完成后状态应等于「第一个点亮的下游节点」→ ${out.expectedAfterPick}`,
    pass: out.planStatusName === out.expectedAfterPick
      || (out.planPageStatus && out.planPageStatus === out.expectedAfterPick),
    actual: `锁定流程 ${plan.work_flow_id}（${out.workFlow && out.workFlow.flow_name}）`
      + `节点 ${nodeRows.map((n) => `${n.node_name}=${n.available}`).join(' ')}`
      + ` → 期望「${out.expectedAfterPick}」，实际库=${planAfter.status}(${out.planStatusName}) 页面=${out.planPageStatus}`,
  });
  console.log(`[${out.asserts[out.asserts.length - 1].pass ? 'PASS' : 'FAIL'}] TC166-2 ${out.asserts[out.asserts.length - 1].desc}\n      ${out.asserts[out.asserts.length - 1].actual}`);

  // ── 8. 若落到「待发运」→ 点交接发运推进到出库完成 ──────
  if (out.planStatusName === '待发运') {
    log('状态为待发运，执行「交接发运」推进到出库完成');
    await gotoMenu(['出库', '出库计划'], { settle: 4000 });
    const search = page.locator('textarea.order-code-search__textarea:visible').first();
    await search.fill(plan.code);
    await page.locator('button:visible').filter({ hasText: /^查\s*询$/ }).first().click();
    await page.waitForTimeout(4000);

    const row = page.locator('tbody tr:visible').filter({ hasText: plan.code }).first();
    await row.locator('.ant-checkbox-input, input[type=checkbox]').first().check({ force: true })
      .catch(async () => { await row.locator('.ant-checkbox-wrapper').first().click({ force: true }); });
    await page.waitForTimeout(800);

    const shipBtn = page.locator('button:visible').filter({ hasText: /交接发运/ }).first();
    out.shipBtnFound = await shipBtn.count();
    if (out.shipBtnFound) {
      await shipBtn.click();
      await page.waitForTimeout(2000);
      out.shipConfirm = await ui.confirmDialog(page);
      await page.waitForTimeout(3500);
      const after = dbQuery(
        `SELECT status FROM shipment_plan WHERE shipment_order_code='${orderNo}'`
      )[0] || {};
      out.planAfterShip = after;
      out.shipStatusName = PLAN_STATUS[after.status] || String(after.status);
      push('TC166-3', '点亮交接发运：点「交接发运」后应变为出库完成',
        out.shipStatusName === '出库完成',
        `点击后 status=${after.status}(${out.shipStatusName}) 提示=${JSON.stringify(await ui.readToasts(page))}`);
    } else {
      out.steps.push('未找到「交接发运」按钮');
    }
  }

  const pass = out.asserts.filter((x) => x.pass).length;
  out.summary = `${pass}/${out.asserts.length} 通过`;
  // 执行器约定：fails 只放「脚本跑通但断言不成立」的项
  out.fails = out.asserts.filter((x) => !x.pass);

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('\n' + '='.repeat(70));
  console.log('汇总:', out.summary);
  console.log('OUT=' + OUT);

  await closeBrowser();
  // ★ 分析型脚本：断言不成立 → 退出码仍为 0，结论由产物 fails 字段表达
  process.exit(0);
})().catch(async (e) => {
  console.error('FAIL:', e.message);
  console.error(String(e.stack || '').slice(0, 1200));
  try { fs.writeFileSync(OUT, JSON.stringify({ error: e.message, stack: String(e.stack || '') }, null, 2), 'utf8'); } catch (x) {}
  await closeBrowser();
  process.exit(2);
});
