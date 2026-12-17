# -*- coding: utf-8 -*-
"""一键全流程调度器: 录单->发布->协商升级->分配->双线处理审核->双线申诉->申诉处理审核->终态
用法:
  python run_full_flow.py                # 全新开始(含录单)
  python run_full_flow.py --wb 800503235918   # 从指定单号续跑(跳过录单)
失败即停, 修复后可用 --wb 续跑.
"""
import sys, os, time, subprocess, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from importlib import import_module
c = import_module("00_common")

STEPS = [
    ("10_record.py",            "录单"),
    ("20_publish.py",           "发布0604"),
    ("30_negotiate_escalate.py","协商+升级总部"),
    ("40_assign.py",            "总部分配"),
    ("50_handle_arb.py",        "处理-仲裁线"),
    ("51_audit_arb.py",         "审核-仲裁线"),
    ("60_handle_claim.py",      "处理+审核-理赔线"),
    ("70_appeal_arb.py",        "双线申诉(责任网点+申报网点)"),
    ("81_appeal_audit.py",      "申诉处理×2+申诉审核×2"),
    ("90_verify_final.py",      "终态校验"),
]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wb", help="指定运单号续跑(跳过录单)")
    args = ap.parse_args()

    # token 预检(必看响应体)
    ok, msg = c.check_token_alive()
    print(f"[预检] {msg}")
    if not ok:
        print("!! 中止: 请先更新 TMS_TOKEN")
        sys.exit(2)

    if args.wb:
        c.write_waybill(args.wb)
        print(f"[续跑] 使用单号 {args.wb}, 跳过录单")
        steps = STEPS[1:]
    else:
        steps = STEPS

    report = [f"# 仲裁全流程执行报告", f"- 时间: {time.strftime('%Y-%m-%d %H:%M:%S')}", f"- 单号: {args.wb or '(新录单)'}", "", "| 步骤 | 脚本 | 结果 | 耗时 |", "|---|---|---|---|"]
    all_ok = True
    for script, name in steps:
        print(f"\n{'='*50}\n>>> [{name}] {script}\n{'='*50}")
        t0 = time.time()
        r = subprocess.run([sys.executable, os.path.join(HERE, script)], capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=HERE)
        dt = time.time() - t0
        ok_step = r.returncode == 0
        print(r.stdout[-1500:] if r.stdout else "")
        if r.stderr:
            print("STDERR:", r.stderr[-500:])
        report.append(f"| {name} | {script} | {'✅' if ok_step else '❌'} | {dt:.0f}s |")
        print(f">>> [{name}] {'✅ PASS' if ok_step else '❌ FAIL'} ({dt:.0f}s)")
        if not ok_step:
            all_ok = False
            report.append(f"\n> ❌ 在「{name}」失败, 已中断. 修复后: python run_full_flow.py --wb $(cat current_waybill.txt)")
            break
    if all_ok:
        wb = c.read_waybill()
        report.append(f"\n**✅ 全流程闭环: {wb} 双线已完结/已完结**")
    rp = os.path.join(c.EVID, "full_flow_report.md")
    os.makedirs(c.EVID, exist_ok=True)
    open(rp, "w", encoding="utf-8").write("\n".join(report))
    print(f"\n[报告] {rp}")
    sys.exit(0 if all_ok else 1)

if __name__ == "__main__":
    main()
