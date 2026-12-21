# -*- coding: utf-8 -*-
"""步骤0: 分层环境预检 + token有效性 + 单据状态
检查层: python -> playwright -> chromium -> 网络 -> token -> 单据定位
任一层失败给出修复提示; 全绿才继续跑流程.
用法: python 01_health_check.py   (需要 TMS_TOKEN 环境变量的是第5层)
"""
import sys, os, json

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

def check_python():
    v = sys.version_info
    ok = (v.major, v.minor) >= (3, 8)
    return ok, f"{v.major}.{v.minor}.{v.micro}" + ("" if ok else "  → 需 Python>=3.8")

def check_playwright():
    try:
        import playwright
        try:
            ver = playwright.__version__
        except Exception:
            ver = "已安装"
        return True, ver
    except ImportError:
        return False, "未安装  →  pip install playwright"

def check_chromium():
    try:
        from playwright.sync_api import sync_playwright
        p = sync_playwright().start()
        try:
            b = p.chromium.launch(headless=True)
            b.close()
            return True, "chromium 可正常启动"
        finally:
            p.stop()
    except Exception as e:
        msg = str(e)
        if "Executable doesn't exist" in msg:
            return False, "浏览器二进制缺失  →  python -m playwright install chromium --only-shell"
        if "missing dependencies" in msg or "Host system" in msg:
            return False, "Linux 缺系统库  →  playwright install-deps chromium (libnss3 等)"
        if "Timeout" in msg:
            return False, "浏览器启动超时(资源不足?)  →  检查容器内存/CPU限制"
        return False, msg[:150]

def check_network():
    import urllib.request, urllib.error
    targets = [
        ("主应用 jt-ll", "http://jt-ll.test.ztoeco.com/dashboard"),
        ("网关 gateway-ll", "http://gateway-ll.test.ztoeco.com/qcms-gw-eco/api/qcms/arbitrationClaimsManage/findByPage"),
    ]
    msgs, ok_all = [], True
    for name, url in targets:
        try:
            req = urllib.request.Request(url, method="GET")
            with urllib.request.urlopen(req, timeout=15) as r:
                msgs.append(f"{name}: HTTP {r.status}")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 405, 400):
                msgs.append(f"{name}: HTTP {e.code}(鉴权拒绝=网络可达)")  # 有响应即网络通
            else:
                ok_all = False
                msgs.append(f"{name}: HTTP {e.code}  →  检查网关状态")
        except Exception as e:
            ok_all = False
            msgs.append(f"{name}: 不可达 ({str(e)[:60]})  →  检查内网/VPN/防火墙白名单")
    return ok_all, "; ".join(msgs)

def check_token():
    from importlib import import_module
    c = import_module("00_common")
    ok, msg = c.check_token_alive()
    if not ok:
        msg += "  →  向用户要新 token (浏览器F12 -> localStorage['MICRO_APP_MAIN_TOKEN_KEY']); 注意: HTTP 200 但 body code=408 也是失效!"
    return ok, msg

def check_waybill():
    """token+环境全绿才跑: 定位单据当前状态(哪个子页签/什么按钮)"""
    from importlib import import_module
    c = import_module("00_common")
    wb = c.read_waybill()
    if not wb:
        return True, "current_waybill.txt 为空 → 全新跑法: run_full_flow.py (含录单)"
    p, b, page = c.launch()
    try:
        c.login(page)
        c.switch_org(page, c.ORG_HQ)
        c.open_arbitration(page)
        for kw in ["全部", "待处理(", "处理中(", "已完结"]:
            c.click_subtab(page, kw)
            row = page.locator("tbody tr").filter(has_text=wb).first
            if row.count():
                stat = c.row_status(page, wb)[:200]
                return True, f"{wb} 在[{kw}]: {stat}"
        return False, f"{wb} 未在任何页签(可能已被取消/清理, 用 run_full_flow.py 重录)"
    finally:
        b.close(); p.stop()

CHECKS = [
    ("1.Python",      check_python),
    ("2.Playwright",  check_playwright),
    ("3.Chromium",    check_chromium),
    ("4.网络连通",     check_network),
    ("5.Token",       check_token),
    ("6.单据定位",     check_waybill),
]

def main():
    print("=" * 62)
    print("TMS仲裁全流程 环境预检")
    print("=" * 62)
    all_ok = True
    for name, fn in CHECKS:
        try:
            ok, msg = fn()
        except Exception as e:
            ok, msg = False, f"检查本身异常: {e}"
        mark = "✅" if ok else "❌"
        print(f"{mark} {name:14s} {msg}")
        if not ok:
            all_ok = False
            if name.startswith("5"):  # token挂了就不用跑6了
                print("⏭️  6.单据定位   跳过(前置失败)")
                break
    print("=" * 62)
    print("结论: " + ("✅ 环境就绪, 可跑 run_full_flow.py" if all_ok else "❌ 按上面提示修复后重试"))
    sys.exit(0 if all_ok else 1)

if __name__ == "__main__":
    main()
