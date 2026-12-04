#!/usr/bin/env node
/**
 * 单条复核链路执行器。
 *
 * 用法：
 *   node review-chain.js --order 2026120103001 --dry-run   只扫单，打印明细（不消耗订单）
 *   node review-chain.js --order 2026120103001             扫单 → 逐件扫 → 提交
 *   node review-chain.js --order xxx --with-material       额外跑包材 + 完成复核
 *
 * 依据：references/07-接口契约与自动化.md
 *
 * ⚠ 重要：每次扫单都会绑定新容器并推进状态（05 F-07），
 *         同一订单反复跑会消耗待复核量。重复验证请换订单。
 */
'use strict';

const { api, cfg, isSessionExpired, packMaterialHit } = require('./client');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const ORDER = arg('order');
const DRY = arg('dry-run', false) === true;
const WITH_MATERIAL = arg('with-material', false) === true;
const MATERIAL = arg('material', null);

if (!ORDER || ORDER === true) {
  console.error('用法: node review-chain.js --order <订单/ERP/波次号> [--dry-run] [--with-material]');
  process.exit(2);
}

function fail(msg) {
  console.error('✗ ' + msg);
  process.exit(1);
}

(async () => {
  const c = cfg();

  // ── ① 扫单 ──────────────────────────────────────────────
  console.log(`\n[1/5] 扫单 ${ORDER}`);
  const s1 = await api.scanOrder(ORDER);
  if (isSessionExpired(s1)) fail('登录过期，请更新 config.json');
  if (!s1.success) {
    if (/0019/.test(String(s1.code)) || /配置不存在/.test(String(s1.msg))) {
      fail(`${s1.code || ''} ${s1.msg}\n  → PDA 功能配置 id 与 menuId(${c.btnId}) 不对齐，见 05 F-01`);
    }
    fail(`${s1.code || ''} ${s1.msg}`);
  }

  const g = s1.result;
  const groupId = g.groupId;
  const container = g.containerCode;
  console.log(`    groupId=${groupId}  container=${container}  scanMode=${g.scanMode}  自动封箱=${g.boxFullAutoSubmit}`);
  const scatter = g.scatterItems || [];
  console.log(`    待复核明细 ${scatter.length} 条：`);
  scatter.forEach((it) => {
    console.log(`      - ${it.skuBarcode}  ${it.skuName}  remain=${it.remainQty}  批次=${it.lot}  plan=${it.planCode}`);
  });

  if (scatter.length === 0) fail('该单无散件明细，可能无待复核量或已被消耗（见 05 F-07）');
  if (DRY) {
    console.log('\n--dry-run 结束，未做任何写操作。');
    return;
  }

  // ── ② 逐件扫商品 ────────────────────────────────────────
  console.log(`\n[2/5] 逐件扫商品`);
  let groupKey = '';
  let checkedBoxCount = 0;
  let scanned = 0;
  let sealed = false;

  for (const item of scatter) {
    let remain = Number(item.remainQty) || 0;
    let guard = 0;
    while (remain > 0 && guard < 200) {
      guard++;
      const r = await api.scanSku(groupId, item.skuBarcode, container);
      if (!r.success) {
        const msg = String(r.msg || '');
        // 自动封箱后可能返回"已封箱/完成/包材"类提示，属正常流转
        if (/封箱|完成|包材/.test(msg)) {
          console.log(`    自动封箱：${msg}`);
          sealed = true;
          break;
        }
        fail(`扫 ${item.skuBarcode} 失败：${r.code || ''} ${msg}`);
      }
      const res = r.result || {};
      groupKey = res.groupKey || groupKey;
      checkedBoxCount = res.checkedBoxCount != null ? res.checkedBoxCount : checkedBoxCount;
      scanned++;

      const wait = res.waitItems || [];
      const cur = wait.find((w) => w.checkDetailId === item.checkDetailId);
      const newRemain = cur ? Number(cur.remainQty) : 0;
      console.log(`    第${scanned}次 ${item.skuBarcode} → remain=${newRemain}  已封箱数=${checkedBoxCount}`);

      if (newRemain <= 0) {
        remain = 0;
        if (res.autoSealed || /已封箱/.test(String(res.msg || ''))) sealed = true;
      } else {
        remain = newRemain;
      }
    }
  }
  console.log(`    共扫 ${scanned} 次，groupKey=${groupKey || '(未返回)'}，已封箱 ${checkedBoxCount} 箱`);

  // ── ③ 提交满箱 ──────────────────────────────────────────
  console.log(`\n[3/5] 提交满箱`);
  const checkItems = scatter.map((it) => ({
    checkDetailId: it.checkDetailId,
    skuId: it.skuId,
    submittedQty: Number(it.remainQty) || 0,
  }));
  const sub = await api.submit(container, groupId, groupKey, checkItems);
  if (!sub.success) fail(`提交失败：${sub.code || ''} ${sub.msg}`);
  const sr = sub.result || {};
  console.log(`    成功  boxSeq=${sr.boxSeq}  boxQty=${sr.boxQty}  box=${sr.containerCode}`);
  console.log(`    → 页面应跳 1.3.1 包材录入页（不是扫商品页，见 05 F-09）`);

  if (!WITH_MATERIAL) {
    console.log('\n未加 --with-material，停在包材录入前。');
    console.log('提示：链路未走完，该订单仍有残留占用，下次请换订单再跑。');
    return;
  }

  // ── ④ 扫包材 ────────────────────────────────────────────
  const matCode = MATERIAL && MATERIAL !== true ? MATERIAL : c.defaultPackMaterial;
  console.log(`\n[4/5] 扫包材 ${matCode}`);
  const mat = await api.packMaterial(matCode, c.defaultOwnerId);
  if (isSessionExpired(mat)) fail('登录过期');
  const hit = packMaterialHit(mat, matCode);
  if (!hit) {
    const n = Array.isArray(mat.result) ? mat.result.length : 0;
    fail(
      `未命中包材。success=${mat.success} 候选=${n} 条\n` +
      `  → 注意：success:true 也可能是模糊匹配返回一堆候选，必须查 result（见 05 F-08）`
    );
  }
  console.log(`    命中：${hit.code} ${hit.name}  ${hit.length}×${hit.width}×${hit.height}cm  条码=${hit.barcode}`);

  // ── ⑤ 完成复核 ──────────────────────────────────────────
  console.log(`\n[5/5] 完成复核`);
  const cu = await api.containerUpdate(groupId, container);
  if (!cu.success) fail(`完成复核失败：${cu.code || ''} ${cu.msg}`);
  console.log('    完成复核成功');
  console.log('    finishedInfo:', JSON.stringify(cu.result && cu.result.finishedInfo || cu.result).slice(0, 300));

  console.log('\n✓ 链路执行完毕。');
})().catch((e) => {
  console.error('✗ 异常：', e.message);
  process.exit(1);
});
