// TC-ADD-09.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-09
// 证据：{"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "quoteName len=256 / len=257", "result": "256:code=200 创建成功 / 257:rejected", "created_id": 97452, "message_257": "报价名称最多256个字符", "cleane
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-09',
  title: "1. 第 1 步保存成功，有保存成功提示信息，列表新增 1 条且报价名称完整显示 256 字符<br>2. 第 2 步保",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-09',
  lineage: { 源UI用例: 'TC-ADD-09', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "quoteName len=256 / len=257", "result": "256:code=200 创建成功 / 257:rejected", "created_id": 97452, "message_257": "报价名称最多256个字符", "cleaned": true},
};
