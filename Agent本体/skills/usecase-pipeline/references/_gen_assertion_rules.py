# -*- coding: utf-8 -*-
"""批量生成 6 个域的断言强度规则库（充值域已有，见 assertion_rules.recharge.json）。"""
import io, json, os

BASE = r'D:/tester/ZCodetest/agentqa_test/Agent本体/skills/usecase-pipeline/references'

BASE_RULES = [
    {"id": "R2-英文键名", "chapter": "*", "pattern": "RECHARGE_[A-Z]|pay_[a-z]|HALF_UP",
     "max": 0, "scope": "body", "severity": "P1", "desc": "正文禁英文键名（应白话化）"},
    {"id": "R3-双结论", "chapter": "*", "pattern": "若[^。]{0,30}则", "max": 0, "scope": "expected",
     "severity": "P1", "desc": "预期结果禁双结论（若…则…），应拆为单结论或观察项"},
    {"id": "R7-DB步骤", "chapter": "*", "pattern": "只读库", "max": 0, "scope": "steps",
     "severity": "P2", "desc": "操作步骤禁写 DB 取证动作（只读库/查表应移入测试方法）"},
    {"id": "R16-路由括号", "chapter": "*", "pattern": "（路由 /app/#/", "max": 0, "scope": "steps",
     "severity": "P2", "desc": "操作步骤禁写路由括号（菜单路径统一）"},
]

DOMAINS = {
    "tax": ("税务信息维护 1.13/7.2/12.24", [
        {"id": "提醒按人弹", "chapter": "*", "pattern": "弹框|去重|按人", "min": 1,
         "scope": "expected", "severity": "P0", "desc": "提醒弹框须断言按人弹/一人多省区汇总一框（Q20）"},
        {"id": "修改明细", "chapter": "DETAIL", "pattern": "修改明细", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "修改明细须断言覆盖字段全集（失效日期+开票 6 项+附件 5 类）"},
        {"id": "判重", "chapter": "DUP", "pattern": "判重|重复|已存在", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "判重须断言只校验机构+有效期（不校验状态，Q24）"},
        {"id": "提醒窗口", "chapter": "WINDOW", "pattern": "D-30|D\\+30|失效日期|到期", "min": 3,
         "scope": "expected", "severity": "P0", "desc": "提醒触发窗口须断言 D-30/D-15/D-7/D-1/D-0 等边界"},
            {"id": "审批标题", "chapter": "TITLE", "pattern": "标题", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "审批流标题须断言默认值/未传值形态（Q16）"},
        {"id": "状态时点", "chapter": "*", "pattern": "已审核|未审核|已驳回|生效中", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "状态×时点须断言（已审核/未审核/已驳回/生效中）"},
    ]),
    "invoice": ("销项账单 1.6/2.10/3.31/6.18/7.28/9.22/12.24", [
        {"id": "qyDm", "chapter": "*", "pattern": "qyDm|qydm|企业代码", "min": 2,
         "scope": "expected", "severity": "P0", "desc": "乐企传参 qyDm 须断言（写死/取值，Q24~Q32）"},
        {"id": "开票人", "chapter": "*", "pattern": "开票人|kprzjhm|kprzjlx", "min": 1,
         "scope": "expected", "severity": "P1", "desc": "开票人证明/类型须断言（写死值）"},
        {"id": "上传汇总", "chapter": "*", "pattern": "上传|汇总", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "上传发票汇总须断言按销方分别传 xsfsjswjgdm"},
        {"id": "蓝红票", "chapter": "*", "pattern": "蓝票|红票", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "蓝票/红票计数与含税金额须断言"},
        {"id": "开票状态", "chapter": "*", "pattern": "开票状态|已开票|未开票", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "开票状态须断言（已开票/未开票）"},
        {"id": "乐企", "chapter": "*", "pattern": "乐企", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "乐企接口传参优化须断言（Q24~Q32）"},
    ]),
    "empty-warehouse": ("空仓政策 10.27/12.24", [
        {"id": "左开右闭边界", "chapter": "QK6", "pattern": "左开右闭|300\\.01|0kg|0 千克", "min": 2,
         "scope": "expected", "severity": "P0", "desc": "重量段左开右闭与 300/300.01/0kg 边界须断言"},
        {"id": "累计段", "chapter": "*", "pattern": "累计段", "min": 3,
         "scope": "expected", "severity": "P0", "desc": "累计重量段字段须断言（新增/空值/赋值）"},
        {"id": "判重", "chapter": "QK2", "pattern": "判重|重叠|相邻|包含", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "判重须断言六维（时间/网点/中转/段/空值/产品不入键）"},
        {"id": "补扣", "chapter": "QK8", "pattern": "补扣|diff|增量", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "补扣公式与边界（diff<=0/增量0/min）须断言"},
        {"id": "快照不重算", "chapter": "*", "pattern": "快照|不重算", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "快照不重算/历史保留原段须断言"},
        {"id": "账单重量段", "chapter": "QK7", "pattern": "重量段", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "累计账单重量段=政策累计段/空值空须断言"},
    ]),
    "volume": ("货量考核政策 10.27/12.24", [
        {"id": "判重", "chapter": "QP2", "pattern": "判重|合并|重复", "min": 3,
         "scope": "expected", "severity": "P0", "desc": "判重六维/合并九键须断言"},
        {"id": "导出列", "chapter": "QP5", "pattern": "导出|18|29|使用记录", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "导出 18/29/7 列口径须断言"},
        {"id": "回刷", "chapter": "*", "pattern": "回刷|不重算|回算", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "回刷不重算/回算范围须断言"},
        {"id": "首分拨来源", "chapter": "*", "pattern": "首分拨|考核来源|上一站", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "优化点四首分拨/考核来源须断言（Q6）"},
        {"id": "累计", "chapter": "*", "pattern": "累计", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "累计账单/存量增量须断言"},
    ]),
    "platform": ("平台价格 11.30/12.24", [
        {"id": "两仓", "chapter": "*", "pattern": "业务仓|操作仓|两仓", "min": 3,
         "scope": "expected", "severity": "P0", "desc": "单仓规则须断言两仓齐全/同仓（Q3）"},
        {"id": "面单费", "chapter": "*", "pattern": "面单费|箱数", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "面单费 主单金额×1+子单单价×箱数 须断言（Q4）"},
        {"id": "单仓", "chapter": "*", "pattern": "单仓", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "单仓规则须断言（仅同仓，Q3）"},
        {"id": "匹配", "chapter": "*", "pattern": "匹配", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "匹配计费维度/通配兜底须断言（Q5）"},
        {"id": "导入模板", "chapter": "*", "pattern": "导入|模板", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "导入双模板/列须断言（Q4）"},
    ]),
    "delivery": ("配送价格 11.30/12.24", [
        {"id": "两仓", "chapter": "*", "pattern": "业务仓|操作仓|两仓", "min": 3,
         "scope": "expected", "severity": "P0", "desc": "单仓规则须断言两仓齐全（Q1-A）"},
        {"id": "单仓", "chapter": "*", "pattern": "单仓", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "单仓仅同仓须断言（Q1-A）"},
        {"id": "快递配送费", "chapter": "*", "pattern": "快递费|配送费", "min": 3,
         "scope": "expected", "severity": "P1", "desc": "快递费/配送费两费项须断言（互斥/独立）"},
        {"id": "W4", "chapter": "*", "pattern": "W4|回归集", "min": 1,
         "scope": "expected", "severity": "P1", "desc": "W4 回归集须断言（152 条影响面）"},
        {"id": "金额", "chapter": "*", "pattern": "88\\.5|55|143\\.5|89", "min": 2,
         "scope": "expected", "severity": "P1", "desc": "金额算式（88.5/55/143.5 等）须断言"},
    ]),
}

for name, (req, rules) in DOMAINS.items():
    out = {"requirement": req, "source": "2026-12-17 断言强度检查落地（BRIEF §四 + 域标准 §3.1 + 历史质疑归因）", "rules": BASE_RULES + rules}
    path = os.path.join(BASE, f"assertion_rules.{name}.json")
    io.open(path, "w", encoding="utf-8", newline="\n").write(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(f"OK {name}: {len(BASE_RULES)+len(rules)} rules -> {path}")
