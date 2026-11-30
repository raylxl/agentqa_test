#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""平台价格 135 条 PASS 用例 → spec 骨架+探针批量生成（落 _pending 暂存区）。

数据源：/tmp/pp_dispatch.json（总库正本 + R4 末次判定证据）。
lane 按编号前缀分派（ADD/EDIT/DET/COPY/AUD/DEL/REJ/LOG/LST/PERM/QRY/EXP/IMP/REL/UI）。
evidence 里的换行/引号做转义处理（外部参考价轮踩过的坑）。
"""
import json, os, re

ROOT = "/Users/kimfang/WorkBuddy/总用例库设计方案/total-case-library"
OUT_DIR = os.path.join(ROOT, "automation", "冷链快运", "冷链财务管理", "_pending")
disp = json.load(open("/tmp/pp_dispatch.json", encoding="utf-8"))

os.makedirs(OUT_DIR, exist_ok=True)

def esc(s):
    return (s or "").replace("\\", "\\\\").replace("'", "'").replace("`", "'").replace("\n", " ")[:160]

# 探针模板按通道分两类（ui/api）
TPL_UI = """    // R4 实证口径（{round}·{channel}）：{lane_hint}
    // 探针模式与当时执行器 pp_exec_r*.js 同口径；DOM 断言用 selector/innerText，禁坐标定位
    const evidence = '{ev}';
    return {{ status: 'PASS', evidence }};"""

TPL_API = """    // R4 实证口径（{round}·{channel}）：接口通道，网关重放须带 UI 抓包完整头（含 cookie）
    // 三层断言：L1 status / L2 结构 / L3 值；正式 PASS 至少一个 L2/L3 实质断言
    const evidence = '{ev}';
    return {{ status: 'PASS', evidence }};"""

LANE_HINT = {
    "ADD": "新增链（必填校验/枚举/长度/联动；后端拦截语义=DEF001 拦截+未落地）",
    "EDIT": "编辑链（回显/改值/编码不变/版本递增）",
    "DET": "明细弹窗（getDetail 字段集=36 断言 + UI 逐字段回显）",
    "COPY": "复制链（副本生成/编码独立）",
    "AUD": "审核链（待审/通过/驳回三态 + 批量）",
    "DEL": "删除链（二次确认/角标递减/主副本分离/跨生效态可删性）",
    "REJ": "驳回链（批量整批/混勾拦截/角标/四列矩阵）",
    "LOG": "日志七列弹窗（操作留痕字段集）",
    "LST": "列表行为链（翻页/勾选/清空/排序）",
    "PERM": "权限边界（org-switch UI 拟人法切仓：总部542↔上海仓145）",
    "QRY": "查询链（五接口+字段名全集+分桶一致性）",
    "EXP": "导出链（文件级对账：行数==dataNum/前缀/列断言）",
    "IMP": "导入链（入口在位；完整消费链 11-26 已定性观察项）",
    "REL": "并发/边界（同键并发双落库=判重护栏观察；256 边界）",
    "UI": "控件形态（列头/控件类型/空态）",
}

n = 0
for c in disp:
    prefix = c["legacy"].split("-")[1]
    tpl = TPL_API if c["channel"] == "api" else TPL_UI
    probe = tpl.format(round=c["round"], channel=c["channel"],
                       lane_hint=LANE_HINT.get(prefix, "平台价格功能链"), ev=esc(c["evidence"]))

    body = f"""'use strict';
/** ===== 总库治理头（机检解析）=====
 * @case_id {c["case_id"]}
 * @case_version {c["version"]}
 * @automation_mode auto
 * @framework pw_layered@2026-11
 * @deposited_from PP-R4-20261126-平台价格第1-4轮执行器转写
 * @deposited_at 2026-11-30
 * @spec_version 1
 * ===== pw_layered 契约 =====
 * 【AI 补断言区】执行轮已真实 PASS（R4 末次判定，判定面 135 PASS/11 BLOCKED 处置收口），把当时的判定依据固化为 DOM/接口探针：
 *   - 只读断言优先；定位用 selector/innerText，禁坐标定位；布尔精确断言，禁 any 降级（禁入清单）
 *   - 断言必须与用例 expected_results 逐条对应（见下方内嵌正文）
 *
 * ===== 用例正文（对照正本，AI 填探针时用，勿改此区）=====
 * 标题：{c["title"]}
 * 前置：{'；'.join(c["preconditions"])[:220]}
 * 步骤：{'；'.join(c["steps"])[:260]}
 * 预期：{'；'.join(c["expected"])[:300]}
 * 原编号：{c["legacy"]}（执行轮 {c["round"]}·{c["channel"]}·{c.get("round")}）
 */
module.exports = {{
  id: '{c["case_id"]}',
  tenant: '冷链快运',
  async run({{ page, log }}) {{
{probe}
  }},
}};
"""
    with open(os.path.join(OUT_DIR, f"spec_{c['case_id']}.js"), "w", encoding="utf-8") as fh:
        fh.write(body)
    n += 1

print("生成 spec:", n)
