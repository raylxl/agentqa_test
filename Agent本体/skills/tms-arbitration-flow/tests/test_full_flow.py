# -*- coding: utf-8 -*-
"""pytest 集成: 全流程回归(按顺序执行各步骤脚本, 任一失败即停)
用法: pytest test_full_flow.py -v --tb=short
依赖: TMS_TOKEN 环境变量 + 当前环境可访问
"""
import os, sys, subprocess, pytest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")

STEPS = [
    ("10_record.py", "录单"),
    ("20_publish.py", "发布0604"),
    ("30_negotiate_escalate.py", "协商+升级总部"),
    ("40_assign.py", "总部分配"),
    ("50_handle_arb.py", "处理-仲裁线"),
    ("51_audit_arb.py", "审核-仲裁线"),
    ("60_handle_claim.py", "处理+审核-理赔线"),
    ("70_appeal_arb.py", "双线申诉"),
    ("81_appeal_audit.py", "申诉处理+审核"),
    ("90_verify_final.py", "终态校验"),
]

def _run_step(script):
    r = subprocess.run([sys.executable, os.path.join(SCRIPTS, script)],
                       capture_output=True, text=True, encoding="utf-8",
                       errors="replace", cwd=SCRIPTS)
    return r

@pytest.fixture(scope="session", autouse=True)
def precheck():
    if not os.environ.get("TMS_TOKEN"):
        pytest.skip("未设置 TMS_TOKEN, 跳过全流程回归")

@pytest.mark.parametrize("script,name", STEPS)
def test_flow_step(script, name, request):
    r = _run_step(script)
    assert r.returncode == 0, f"[{name}] 失败:\n{r.stdout[-800:]}\n{r.stderr[-300:]}"
