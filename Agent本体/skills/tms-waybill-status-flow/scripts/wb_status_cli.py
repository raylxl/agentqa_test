# -*- coding: utf-8 -*-
"""鲸天运单状态造数 CLI —— tms-waybill-status-flow 的入口脚本

三个子命令：

  build   录单 + 一次推进到目标状态，产出单号与状态证据
  advance 拿已有运单号，推进到目标状态
  status  只查状态，不改动

示例：
  python wb_status_cli.py build --target 已签收 --sender-mobile 15000862256
  python wb_status_cli.py build --target 派件中 --count 2 --sender-mobile 15000862256
  python wb_status_cli.py build --target 已录单,已收件,转运中,派件中,已签收 --sender-mobile 15000862256
  python wb_status_cli.py advance --waybill 800503264880 --target 派件中
  python wb_status_cli.py status --waybill 800503264880
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from waybill_flow import (WaybillFlow, FlowError, DbProbe, P_SAVE,
                          P_CHANGE_ORG, STATUS_NAMES, BASE)
import jt_session

ASSETS = os.path.join(os.path.dirname(HERE), "assets")
DEFAULT_TPL = os.path.join(ASSETS, "record_body.json")
RESULT_DIR = os.path.join(os.path.dirname(HERE), "out")


# ── 会话 ────────────────────────────────────────────────────────────────────
def resolve_token(args, org_code=None):
    """取 token：①--token ②环境变量 TMS_TOKEN ③按网点账密登录（推荐）。

    必须按网点取号：造数网点的录单/扫描都校验「登录网点 == 操作网点」，
    用别的账号 token 会直接报 WAYBILL_ERROR_00000601。
    """
    if args.token.strip():
        return args.token.strip()
    env = os.environ.get("TMS_TOKEN", "").strip()
    if env:
        return env
    return jt_session.get_token_for_org(org_code)


# ── DB ──────────────────────────────────────────────────────────────────────
def load_db(secrets_path=None):
    """从凭证文件读 db_pwqsdb 段构造只读探针；缺失则返回 None（退化为接口查状态）。"""
    secrets_path = secrets_path or os.environ.get("AGENT_SECRETS", "")
    if not secrets_path:
        pkg = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
        guess = os.path.join(pkg, "公司包", "agent-secrets.json")
        if os.path.exists(guess):
            secrets_path = guess
    if not secrets_path or not os.path.exists(secrets_path):
        return None
    try:
        sec = json.load(open(secrets_path, encoding="utf-8"))
        d = sec.get("db_pwqsdb") or {}
        if not d.get("host") or not d.get("pass"):
            return None
        return DbProbe(d["host"], d["port"], d["user"], d["pass"])
    except Exception:
        return None


# ── 录单 ────────────────────────────────────────────────────────────────────
def build_record_body(tpl_path, sender_mobile, sender_name=None,
                      receiver_name=None, receiver_mobile=None, remark=None,
                      waybill_time=None):
    """读模板 → 改寄件人/备注/时间 → 返回请求体。模板为 Python 字面量或 JSON。"""
    raw = open(tpl_path, encoding="utf-8").read()
    raw = re.sub(r"self\.all_val\[[^\]]+\]", "null", raw)
    try:
        body = json.loads(raw)
    except Exception:
        import ast
        body = ast.literal_eval(raw)

    now = waybill_time or datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    body["waybillNo"] = None
    body["waybillTime"] = now
    body["originalNo"] = ""
    body["orderNo"] = None
    body["remark"] = remark or f"状态造数-{sender_mobile}"
    if sender_mobile:
        body["sender"]["senderMobile"] = sender_mobile
        body["sender"]["senderPhone"] = None
    if sender_name:
        body["sender"]["senderName"] = sender_name
        body["sender"]["senderCompany"] = sender_name
    if receiver_name:
        body["consignee"]["consigneeName"] = receiver_name
        body["consignee"]["consigneeCompany"] = receiver_name
    if receiver_mobile:
        body["consignee"]["consigneeMobile"] = receiver_mobile
    return body


def create_waybill(flow, body, sender_org):
    flow.change_org(sender_org)
    j = flow.post("录单", P_SAVE, body)
    wb = j.get("result")
    if not wb or len(str(wb)) != 12 or not str(wb).startswith("8"):
        raise FlowError("录单", f"返回单号异常: {wb}（应 12 位 8 开头）")
    return str(wb)


# ── 子命令 ──────────────────────────────────────────────────────────────────
def cmd_status(flow, args):
    flow.waybill = args.waybill
    snap = flow.snapshot()
    if not snap.get("exists", True):
        print(f"运单 {args.waybill} 在库中不存在")
        return 1
    print(json.dumps(snap, ensure_ascii=False, indent=2, default=str))
    return 0


def cmd_advance(flow, args):
    flow.prepare(args.waybill)
    snap = flow.to_status(args.target, max_wait=args.wait)
    print(f"\n结果: {flow.waybill} → {snap.get('status_name')}({snap.get('code')})")
    return 0


def cmd_build(flow, args):
    targets = [t.strip() for t in args.target.replace("，", ",").split(",") if t.strip()]
    body_tpl = build_record_body(
        args.template, args.sender_mobile, args.sender_name,
        args.receiver_name, args.receiver_mobile, args.remark)

    sender_org = str(body_tpl["sender"]["sendOrgCode"])

    # 必须用寄件网点自己的账号：录单校验「登录网点 == 寄件网点」
    if not args.token.strip() and not os.environ.get("TMS_TOKEN", "").strip():
        print(f"[会话] 按寄件网点 {sender_org} 取账号登录")
        flow.token = jt_session.get_token_for_org(sender_org)

    results = []
    for t in targets:
        for k in range(args.count):
            label = f"{t}" + (f"#{k+1}" if args.count > 1 else "")
            print(f"\n{'='*80}\n### 造 {label}  (寄件人 {args.sender_mobile})")
            wb = None
            try:
                body = dict(body_tpl)
                body["remark"] = f"状态造数-{t}-{args.sender_mobile}"
                wb = create_waybill(flow, body, sender_org)
                print(f"  运单号 = {wb}")
                flow.prepare(wb)
                snap = flow.to_status(t, max_wait=args.wait)
                results.append({"target": t, "waybill": wb, "ok": True,
                                "status": snap.get("status_name"),
                                "code": snap.get("code"),
                                "transport": snap.get("transport"),
                                "sign": snap.get("sign"),
                                "sign_time": snap.get("sign_time")})
                print(f"  ✅ {t} → {snap.get('status_name')}({snap.get('code')})")
            except FlowError as e:
                print(f"  ❌ {e}")
                results.append({"target": t, "waybill": wb,
                                "ok": False, "error": str(e)})

    # 汇总 + 落盘
    print(f"\n{'='*80}\n### 汇总")
    print(f"{'目标状态':<10}{'运单号':<16}{'实际状态':<12}{'状态码':<8}结果")
    for r in results:
        print(f"{r['target']:<10}{str(r.get('waybill')):<16}"
              f"{str(r.get('status') or '-'):<12}{str(r.get('code') or '-'):<8}"
              f"{'OK' if r['ok'] else 'FAIL ' + r.get('error','')}")

    os.makedirs(RESULT_DIR, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    out = os.path.join(RESULT_DIR, f"waybills_{args.sender_mobile}_{stamp}.json")
    json.dump({"created_at": stamp, "sender_mobile": args.sender_mobile,
               "env": BASE, "results": results},
              open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"\n结果落盘: {out}")
    return 0 if all(r["ok"] for r in results) else 1


def main():
    ap = argparse.ArgumentParser(description="鲸天运单状态造数")
    ap.add_argument("--token", default="", help="JWT；缺省走环境变量/包内技能")
    ap.add_argument("--secrets", default="", help="agent-secrets.json 路径（取 DB 只读账号）")
    ap.add_argument("--operator-no", default="315")
    ap.add_argument("--operator-name", default="陆潇雷")
    ap.add_argument("--org", default="", help="操作网点编码；build 默认取模板寄件网点")
    ap.add_argument("--wait", type=int, default=45, help="单步状态等待上限秒")

    sub = ap.add_subparsers(dest="cmd", required=True)

    b = sub.add_parser("build", help="录单并推进到目标状态")
    b.add_argument("--target", required=True,
                   help="目标状态，可逗号分隔多个：已录单,已收件,转运中,派件中,已签收")
    b.add_argument("--count", type=int, default=1, help="每个目标状态造几张")
    b.add_argument("--sender-mobile", required=True)
    b.add_argument("--sender-name", default="")
    b.add_argument("--receiver-name", default="")
    b.add_argument("--receiver-mobile", default="")
    b.add_argument("--remark", default="")
    b.add_argument("--template", default=DEFAULT_TPL, help="录单请求体模板 JSON")

    a = sub.add_parser("advance", help="推进已有运单")
    a.add_argument("--waybill", required=True)
    a.add_argument("--target", required=True)

    s = sub.add_parser("status", help="查状态")
    s.add_argument("--waybill", required=True)

    args = ap.parse_args()

    # 目标网点：advance/status 从运单详情推不出来，先按命令行或默认取账号
    org_hint = args.org or None
    token = args.token.strip() or os.environ.get("TMS_TOKEN", "").strip()
    if not token:
        token = resolve_token(args, org_hint)

    db = load_db(args.secrets or None)
    if db is None:
        print("⚠ 未取到 DB 只读凭证，状态判定退化为接口查询（可能拿不到状态码）",
              file=sys.stderr)
    flow = WaybillFlow(token, db=db,
                       operator=(args.operator_no, args.operator_name))

    handler = {"build": cmd_build, "advance": cmd_advance, "status": cmd_status}[args.cmd]
    try:
        return handler(flow, args)
    except FlowError as e:
        print(f"\n❌ 失败 {e}", file=sys.stderr)
        print("   已执行步骤记录：", file=sys.stderr)
        for h in flow.history[-8:]:
            print(f"     {h['step']}: code={h['code']} msg={h['msg']}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
