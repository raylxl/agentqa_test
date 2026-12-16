# -*- coding: utf-8 -*-
"""readability_check.py — 用例"给人看"可读性机检（v1 2026-12-14）

检查（分章源或成册均可）：
  R1 标题含技术黑话（报文/JSON/键/qyDm/kprzjhm/kprzjlx/xsfsjswjgdm/断言/取证）→ 告警
  R2 操作步骤格里出现 ZBASE/日志/JSON/报文 → 告警（取证应放"测试方法"）
  R3 预期结果格无界面层词（提示/页面/列表/弹窗/状态/发票号码/金额/按钮）→ 告警
  R4 技术键名出现但同格无白话括号（"（...）"或"即"）→ 提示
退出码：0=无告警；1=有告警（不阻断，供人工看）。
用法：python readability_check.py <md...> [--strict]   # --strict 保留兼容；本脚本无告警/提示分级，两者同义
"""
import argparse, io, os, re, sys

TC_RE = re.compile(r"^####\s+(TC-[A-Za-z0-9-]+)\s+(.+?)（(P[0-3])）")  # 2026-12-15 修：容忍失效标题尾注（~~…~~〔已失效…〕），防字段误归上一块
TECH = re.compile(r"报文|JSON|键名|键|qyDm|kprzjhm|kprzjlx|xsfsjswjgdm|断言|取证|sllsh")
STEP_BAD = re.compile(r"ZBASE|日志|JSON|报文")
UI_WORDS = re.compile(r"提示|页面|列表|弹窗|状态|发票号码|发票号|金额|按钮|页签|下拉|勾选|刷新|列表行|显示")
FIELD_RE = re.compile(r"^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$")

def blocks(text):
    out, cur = [], None
    for ln in text.split("\n"):
        m = TC_RE.match(ln)
        if m:
            if cur:
                out.append(cur)
            # 已失效总碑（~~标题~~〔已失效…〕）不参与可读性检查：其"预期结果"写的是失效说明，必然误报 R3
            cur = None if "〔已失效" in ln else {"id": m.group(1), "title": m.group(2), "prio": m.group(3), "fields": {}}
            continue
        if cur:
            fm = FIELD_RE.match(ln)
            if fm:
                cur["fields"][fm.group(1)] = fm.group(2)
    if cur:
        out.append(cur)
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args()
    warn = 0
    for f in a.files:
        bs = blocks(io.open(f, encoding="utf-8", errors="replace").read())
        if not bs:
            print("[%s] 未解析到用例块" % os.path.basename(f))
            continue
        for b in bs:
            msgs = []
            if TECH.search(b["title"]):
                msgs.append("R1 标题含技术词：%s" % b["title"])
            step = b["fields"].get("操作步骤", "")
            if STEP_BAD.search(step):
                msgs.append("R2 操作步骤含取证操作（应移到测试方法）")
            exp = b["fields"].get("预期结果", "")
            if exp and not UI_WORDS.search(exp):
                msgs.append("R3 预期结果无界面层观测点")
            if exp and re.search(r"qyDm|xsfsjswjgdm|kprzjhm|kprzjlx", exp) and not re.search(r"（[^）]{0,40}(即|意思是|也就是)[^）]{0,60}）|（[^）]{2,80}）", exp):
                msgs.append("R4 技术键名缺白话括号")
            if msgs:
                warn += len(msgs)
                print("[%s] %s %s" % (os.path.basename(f), b["id"], "；".join(msgs)))
    print("---- 告警 %d 条 ----" % warn)
    # 2026-12-16：--strict 原来是死参数（`(warn and a.strict) or False` 恒等于 `bool(warn)`）；本脚本无告警/提示分级，统一按告警算
    return 1 if warn else 0

if __name__ == "__main__":
    sys.exit(main())
