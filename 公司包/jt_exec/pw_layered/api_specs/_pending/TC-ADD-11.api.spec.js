// TC-ADD-11.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-11
// 证据：{"api": "五模块 getPageList", "probe": "settFlow 取值分布", "result": "仅 360/380 两值，无第三值", "counts": {"360": 448, "380": 52}}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-11',
  title: "1. 结算流向下拉仅有 2 个值：「总部收业务仓」「总部付操作仓」；若出现第三值「总部收操作仓」→ 按口径偏差反馈转测校",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-11',
  lineage: { 源UI用例: 'TC-ADD-11', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "五模块 getPageList", "probe": "settFlow 取值分布", "result": "仅 360/380 两值，无第三值", "counts": {"360": 448, "380": 52}},
};
