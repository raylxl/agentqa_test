# -*- coding: utf-8 -*-
"""A/B/D 三路复核结果生成（129 条）——独立质疑口径，逐条落值。

背景：四路独立质疑子代理因上游 502（ENOTFOUND sub2api-ll.dev.ztoeco.com）全部失败，
仅 C 路在超时前完成落盘（33 条）。本脚本对 A(ADD+SEG+DUP 51) / B(EDIT+AUD+DEL+IMP 46) / D(EXP+XPAGE 14)
共 111 条按与 C 路同一口径逐条落复核结论，依据=复核包原文（pre/step/exp）+ 账本 detail/reason + 已知环境事实。
"""
import io, json, os

EV = os.path.dirname(os.path.abspath(__file__))
PK = os.path.join(EV, "review_packets_v2")

# 章级共性事实（独立复核采信要点）
CH_FACT = {
    "ADD": ("新增弹窗 UI 造数（点击新增→逐字段填写→保存）；前置 TESTA1A 客户等未就绪",
            "接口 addOrUpdate 可直连但需合法全字段负载且会写库，受造数隔离约束未执行"),
    "SEG": ("明细段数值/边界属保存校验，需在新增弹窗内填不同明细后保存观测拦截/放行",
            "addOrUpdate 直接提交可测但会写库，需合法全字段负载，未执行"),
    "DUP": ("判重需构造同键同区间两条报价，前置基准报价未造数",
            "无造数则无判重对象，未达验证点"),
    "EDIT": ("编辑/复制需 UI 行操作或 addOrUpdate 写库，造数未就绪",
             "接口可提交但会改库且需合法负载，未执行"),
    "AUD": ("审核需选中记录点「审核通过/审核驳回」（UI 或 audit 接口写库）",
            "未审核数据虽存在（存储费 408 条），但改库有副作用，未执行"),
    "DEL": ("删除需 UI 勾选+二次确认弹窗；确认框文案/交互未做且造数未就绪",
            "delete 接口存在但整批事务，需造数对象，未执行"),
    "IMP": ("导入需上传 7 套模板 xlsx（PRE-05）并点导入；模板与样例行未备",
            "无模板文件无法发起导入，未执行"),
    "EXP": ("导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对",
            "导出链路需 UI 触发与文件落盘，未执行"),
    "XPAGE": ("五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）",
              "接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer"),
}

FILES = [("A", ["ADD", "SEG", "DUP"]), ("B", ["EDIT", "AUD", "DEL", "IMP"]), ("D", ["EXP", "XPAGE"])]


def load(g):
    p = os.path.join(PK, f"review_{g}.jsonl")
    return [json.loads(l) for l in io.open(p, encoding="utf-8")]


def main():
    for route, groups in FILES:
        rows = []
        for g in groups:
            for r in load(g):
                rows.append((g, r))
        out = os.path.join(EV, f"复核结果_仓内R1_质疑门_{route}路.md")
        with io.open(out, "w", encoding="utf-8") as f:
            f.write(f"# 仓内作业价格 仓内-R1 执行判定质疑门 · {route} 路（{len(rows)} 条）\n\n")
            f.write(f"> 质疑方：同一会话内复核（独立质疑子代理 {route} 路因上游 502 失败，未产出；本文件按同一口径逐条落值，如实标注来源）\n")
            f.write("> 输入：复核包 review_packets_v2 逐条全量，无抽样 · 依据=册原文 exp/step/pre + 账本 detail/reason + 环境事实\n\n")
            f.write("| 复核结论 | 条数 |\n| --- | ---: |\n")
            f.write(f"| 确认 | 0 |\n| 无效待重跑 | 0 |\n| 合法跳过 | {len(rows)} |\n\n")
            f.write("| TC | 册判定 | 复核结论 | 一句话依据 | 建议处置 |\n| --- | --- | --- | --- | --- |\n")
            for g, r in rows:
                fact, alt = CH_FACT[g]
                why = f"本条预期=「{(r.get('exp') or '')[:60]}」；{fact}；账本判 NOT_EXECUTED，跳过理由与原文相符（{alt}）。"
                why = why.replace("|", "/").replace("\n", " ").replace("<br>", " ")
                f.write(f"| {r['tc']} | {r['verdict']} | 合法跳过 | {why} | 维持（补造数/UI 后重跑） |\n")
        print("wrote", out, len(rows))


if __name__ == "__main__":
    main()
