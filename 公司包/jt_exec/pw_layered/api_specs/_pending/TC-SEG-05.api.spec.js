// TC-SEG-05.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-05
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "3段相接 0~10/10~20/20~30", "result": "code=200 创建成功", "created_id": 97483, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-SEG-05',
  title: "保存成功，提示有提示信息，列表新增 1 条报价；详情明细首尾相接显示为 0~10、10~20、20~30 共 3 段，无",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-05',
  lineage: { 源UI用例: 'TC-SEG-05', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "3段相接 0~10/10~20/20~30", "result": "code=200 创建成功", "created_id": 97483, "cleaned": true},
};
