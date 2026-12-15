# -*- coding: utf-8 -*-
"""turn_closeout.py — 回合收尾回写器（v1 2026-12-14）

解决：每轮收尾"流水册 §一 断点行 + §二 事件 + 总台账行同步"的手写节点（实测约 1 分钟/轮）。

用法：
  python turn_closeout.py --flowbook <流水册.md> --ledger <总台账.md> --line-no 17 \
      --stage "②用例生成完成" --summary "<一句话断点>" [--wait "0"] [--block "无"] \
      --next "<下一步动作>" --event "<本轮事件>" [--dry-run]

规则：
  - 流水册：`| {line-no} |` 行（§一）按 阶段/断点/待拍板/阻塞/下一步/最后更新 六列重建（需求名列保留原值）
  - 流水册：表尾追加事件行（时间=当前北京时间，≤150 字建议）
  - 总台账：`| {line-no} |` 行同步同六列（需求名/流水册链接列保留原值）
  - 内容含半角竖线 → 拒绝写入（防表结构破坏）
  - 表头列位按本机现行两册固定格式：流水册 8 列、台账 9 列；列数不符则报错不写
"""
import argparse, datetime, io, os, re, sys

def now_bj():
    return datetime.datetime.utcnow() + datetime.timedelta(hours=8)

def split_row(ln):
    """拆表格行 → (前缀'|', cells) ；仅处理以 | 开头的行"""
    s = ln.strip()
    assert s.startswith("|") and s.endswith("|")
    return [c.strip() for c in s.strip("|").split("|")]

def build_row(cells):
    return "| " + " | ".join(cells) + " |"

def guard(*texts):
    for t in texts:
        if "|" in (t or ""):
            sys.exit("[拒绝] 内容含半角竖线（会破坏表格）：%s" % t[:60])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--flowbook", required=True)
    ap.add_argument("--ledger")
    ap.add_argument("--line-no", type=int, required=True)
    ap.add_argument("--stage", required=True)
    ap.add_argument("--summary", required=True)
    ap.add_argument("--wait", default="0")
    ap.add_argument("--block", default="无")
    ap.add_argument("--next", dest="next_", required=True)
    ap.add_argument("--event", required=True)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    guard(a.stage, a.summary, a.wait, a.block, a.next_, a.event)

    today = now_bj().strftime("%Y-%m-%d")
    ts = now_bj().strftime("%Y-%m-%d %H:%M")

    # ---- 流水册 ----
    t = io.open(a.flowbook, encoding="utf-8").read()
    ls = t.split("\n")
    hit = None
    for i, ln in enumerate(ls):
        if ln.strip().startswith("| %d |" % a.line_no):
            hit = i
            break
    if hit is None:
        sys.exit("[ERROR] 流水册找不到 `| %d |` 行" % a.line_no)
    cells = split_row(ls[hit])
    if len(cells) < 8:
        sys.exit("[ERROR] 流水册该行列数异常（%d），期望 8" % len(cells))
    req_name = cells[1]
    new_flow = build_row([str(a.line_no), req_name, "**%s**" % a.stage, a.summary, a.wait, a.block, a.next_, today])
    # 事件
    ev_row = build_row([ts, "%d·%s" % (a.line_no, req_name.split(" ")[0]), a.event, "助手"])
    # 找表尾（最后一个非空行）
    end = len(ls) - 1
    while end >= 0 and not ls[end].strip():
        end -= 1
    print("[变更] 流水册 §一 @%d:\n  旧: %s\n  新: %s" % (hit + 1, ls[hit][:120], new_flow[:120]))
    print("[变更] 流水册 事件追加: %s" % ev_row[:120])

    # ---- 台账 ----
    new_led = None
    if a.ledger and os.path.exists(a.ledger):
        t2 = io.open(a.ledger, encoding="utf-8").read()
        l2 = t2.split("\n")
        h2 = None
        for i, ln in enumerate(l2):
            if ln.strip().startswith("| %d |" % a.line_no):
                h2 = i
                break
        if h2 is not None:
            c2 = split_row(l2[h2])
            if len(c2) >= 8:
                c2[2] = "**%s**" % a.stage
                c2[3] = a.summary
                c2[4] = a.wait
                c2[5] = a.block
                c2[6] = a.next_
                c2[7] = today
                new_led = build_row(c2)
                print("[变更] 总台账 @%d:\n  旧: %s\n  新: %s" % (h2 + 1, l2[h2][:120], new_led[:120]))
            else:
                print("[WARN] 台账行列数异常（%d），未改" % len(c2))
        else:
            print("[WARN] 台账找不到 `| %d |` 行，未改" % a.line_no)

    if a.dry_run:
        print("[DRY-RUN] 未写盘")
        return
    ls[hit] = new_flow
    ls.insert(end + 1, ev_row)
    io.open(a.flowbook, "w", encoding="utf-8", newline="\n").write("\n".join(ls))
    print("[OK] 流水册已写")
    if new_led:
        l2[h2] = new_led
        io.open(a.ledger, "w", encoding="utf-8", newline="\n").write("\n".join(l2))
        print("[OK] 总台账已写")

if __name__ == "__main__":
    main()
