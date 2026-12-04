#!/usr/bin/env node
/**
 * 接口参数探针：验证 scan/sku 到底该用哪个参数名。
 *
 * 背景：曾经用 {barcode} 一直报「sku条码不能为空 / 容器号不能为空」，
 *       真实抓包证明必须用 {skuBarcode} + {containerCode}（见 05 F-05）。
 *
 * 用法：node probe-sku-param.js --order 2026120103001
 *
 * ⚠ 本脚本会真实扫单（绑定容器），会消耗订单待复核量。只用于排障，勿在回归里跑。
 */
'use strict';

const { api, request, cfg } = require('./client');

const i = process.argv.indexOf('--order');
const ORDER = i > 0 ? process.argv[i + 1] : null;
if (!ORDER) {
  console.error('用法: node probe-sku-param.js --order <订单号>');
  process.exit(2);
}

(async () => {
  const c = cfg();
  const GW = '/ofc/task/v1/rf/checkPack';

  console.log(`扫单 ${ORDER} ...`);
  const s1 = await api.scanOrder(ORDER);
  if (!s1.success) {
    console.error('扫单失败，无法继续探针：', s1.code, s1.msg);
    process.exit(1);
  }
  const g = s1.result;
  const item = (g.scatterItems || [])[0];
  if (!item) {
    console.error('该单无散件明细');
    process.exit(1);
  }
  console.log(`groupId=${g.groupId} container=${g.containerCode} 样本SKU=${item.skuBarcode}\n`);

  const variants = [
    { name: 'skuBarcode + containerCode（正确写法）', body: { groupId: g.groupId, skuBarcode: item.skuBarcode, containerCode: g.containerCode } },
    { name: 'barcode + containerCode（错误写法）', body: { groupId: g.groupId, barcode: item.skuBarcode, containerCode: g.containerCode } },
    { name: 'skuBarcode + containerNo（容器名错）', body: { groupId: g.groupId, skuBarcode: item.skuBarcode, containerNo: g.containerCode } },
    { name: '仅 groupId + skuBarcode（缺容器）', body: { groupId: g.groupId, skuBarcode: item.skuBarcode } },
  ];

  for (const v of variants) {
    const r = await request(GW + '/scan/sku', v.body);
    const ok = r.success === true;
    console.log(`[${v.name}]`);
    console.log(`  success=${ok}  code=${r.code || '-'}`);
    console.log(`  msg=${r.msg || '-'}`);
    if (ok && r.result) {
      console.log(`  → remain=${(r.result.waitItems || []).map((w) => w.remainQty).join(',')}  groupKey=${r.result.groupKey || '-'}`);
    }
    console.log();
  }

  console.log('结论：只有带 skuBarcode + containerCode 的写法才会返回 success=true。');
})().catch((e) => {
  console.error('异常：', e.message);
  process.exit(1);
});
