// TC-IMP-08.api.spec.js — 仓内-R1 PASS 沉淀（ui 通道 · round=5）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-IMP-08
// 证据：UI实测：包装服务费页签导入 imp08_bad.xlsx（3行：IMP08-包装-1216A 客户TESTI9B、IMP08-包装-1216B 客户TESTI9C、IMP08-包装-1216C 客户为空 合法格式）→ 导入结果「仓链云仓-仓内操作价格-包装 imp08_bad.xlsx 导入失败 行数0 数据校验不通过」；错误详情 第1/2行「客户不存在:TESTI9B/TESTI9C + 与数据库中的报价 IMP02-包装-1216B 重复」、第3行「与数据库中的报价 IMP02-包装-1216B 重复」；列表总条数 222 → 222（一致）；按 quoteName=IMP08- 查询 0 条、按 quoteName=TESTI9 查询 0 条 → 第3行合法报价与 TESTI9B/TESTI9C 记录均未写入。
// 沉淀状态：草稿（未实跑）——判定依据为ui通道实测（见 evidence/detail）
module.exports = {
  id: 'TC-IMP-08',
  title: "包装服务费页签记录总条数→导入非法模板→查看提示信息与列表记录",
  tenant: '智冷仓链',
  taskId: 'TC-IMP-08',
  lineage: { 源UI用例: 'TC-IMP-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "UI实测：包装服务费页签导入 imp08_bad.xlsx（3行：IMP08-包装-1216A 客户TESTI9B、IMP08-包装-1216B 客户TESTI9C、IMP08-包装-1216C 客户为空 合法格式）→ 导入结果「仓链云仓-仓内操作价格-包装 imp08_bad.xlsx 导入失败 行数0 数据校验不通过」；错误详情 第1/2行「客户不存在:TESTI9B/TESTI9C + 与数据库中的报价 IMP02-包装-1216B 重复」、第3行「与数据库中的报价 IMP02-包装-1216B 重复」；列表总条数 222 → 222（一致）；按 quoteName=IMP08- 查询 0 条、按 quoteName=TESTI9 查询 0 条 → 第3行合法报价与 TESTI9B/TESTI9C 记录均未写入。",
};
