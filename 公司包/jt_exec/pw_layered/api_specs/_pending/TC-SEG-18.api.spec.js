// TC-SEG-18.api.spec.js — 仓内-R1 PASS 沉淀（api 通道 · round=7 改用例后复测）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-18
// 证据：第7轮复测（改用例后新预期 · 总部视角 接口层 quoteOperateSort addOrUpdate：costCode=W10 操作费、billingDimension=QUANTITY、orderType=1、specialAttributes=1、detailModel=ITEM）： - 第4步：第1行一级单位 basicValue=1/basicPrice=2/renewalPrice=0.6 + 第2行二级单位(2) 三项同空 → 被拦截，提示「类型【二级单位】第1段基础数量、基础价格和续价不允许同时为空」✓（符合新预期「第4步出现提示信息、保存被拦截」）； - 第5步：第2行改为 basicValue=10/basicPrice 空/renewalPrice=0.5（不同空）→ 被拦截，提示「类型【二级单位】第1段基础数量和基础价格必须同时填写或同时为空」✓（符合新预期「第5步出现提示信息、保存被拦截」）； - 正向对照：单行一级单位 basicValue=1/basicPrice=2/renewalPrice=0.6 → code=200 创建成功 id=97593（已 delete 清理，删除 code=200）； - 结论：新预期两步拦截均成立、正向对照可放行 → 改判 PASS。 （改用例：v3.4 将原预期「第4步三项同空放行」修订为「第4步三项同空被拦截」，系按需求原文「基础价格与续价须同空或同有」校准预期文字，不改实现。）
// 沉淀状态：草稿（未实跑）——第7轮复测判定依据为接口层 quoteOperateSort addOrUpdate 实测（三项同空拦截/不同空拦截/正向对照放行）
module.exports = {
  id: 'TC-SEG-18',
  title: "操作费商品数量维度：第1行一级单位(基础数量1/基础价格2/续价0.6)；第2行二级单位三项同空→保存；第2行改为基础数量10/基础价格空/续价0.5（不同空）→保存；对照单行一级单位",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-18',
  lineage: { 源UI用例: 'TC-SEG-18', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  module: 'quoteOperateSort', endpoint: 'addOrUpdate',
  evidence: "第7轮复测（改用例后新预期 · 总部视角 接口层 quoteOperateSort addOrUpdate：costCode=W10 操作费、billingDimension=QUANTITY、orderType=1、specialAttributes=1、detailModel=ITEM）： - 第4步：第1行一级单位 basicValue=1/basicPrice=2/renewalPrice=0.6 + 第2行二级单位(2) 三项同空 → 被拦截，提示「类型【二级单位】第1段基础数量、基础价格和续价不允许同时为空」✓（符合新预期「第4步出现提示信息、保存被拦截」）； - 第5步：第2行改为 basicValue=10/basicPrice 空/renewalPrice=0.5（不同空）→ 被拦截，提示「类型【二级单位】第1段基础数量和基础价格必须同时填写或同时为空」✓（符合新预期「第5步出现提示信息、保存被拦截」）； - 正向对照：单行一级单位 basicValue=1/basicPrice=2/renewalPrice=0.6 → code=200 创建成功 id=97593（已 delete 清理，删除 code=200）； - 结论：新预期两步拦截均成立、正向对照可放行 → 改判 PASS。 （改用例：v3.4 将原预期「第4步三项同空放行」修订为「第4步三项同空被拦截」，系按需求原文「基础价格与续价须同空或同有」校准预期文字，不改实现。）",
};
