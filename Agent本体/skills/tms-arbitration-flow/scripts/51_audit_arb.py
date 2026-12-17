# -*- coding: utf-8 -*-
"""步骤6: 总部审核-仲裁线(意见+审核通过) -> 仲裁线待申诉"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

def run(expect_tab="仲裁审核"):
    wb = c.read_waybill()
    assert wb, "!! 无单号"
    p, b, page = c.launch()
    try:
        c.login(page)
        assert c.switch_org(page, c.ORG_HQ), "!! 切总部失败"
        c.open_arbitration(page)
        row = c.find_row(page, wb, tabs=("待处理(",))
        assert row.count(), "!! 找不到目标行"
        r = c.click_row_btn(page, wb, "审核")
        assert r == "clicked", f"!! 审核按钮: {r}"
        page.wait_for_timeout(6000)
        c.shot(page, f"step6_{expect_tab}_open.png")
        tab = page.evaluate("""()=>{const d=Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0); const dd=d[d.length-1]; const t=dd.querySelector('.el-tabs__item.is-active'); return t?t.textContent.trim():'none'}""")
        print(f"[审核] 当前tab: {tab}")
        ok = c.submit_audit(page, expect_tab)
        stat = c.row_status(page, wb)
        print(f"[审核] 状态: {stat[:220]}")
        print(f"[审核] {'✅ 审核通过' if ok else '!! 失败'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
