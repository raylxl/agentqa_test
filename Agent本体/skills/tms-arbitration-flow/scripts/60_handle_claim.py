# -*- coding: utf-8 -*-
"""步骤7/8: 总部处理+审核-理赔线(切'理赔处理'/'理赔审核'tab, 表单同构)"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

def run():
    wb = c.read_waybill()
    assert wb, "!! 无单号"
    p, b, page = c.launch()
    try:
        c.login(page)
        assert c.switch_org(page, c.ORG_HQ), "!! 切总部失败"
        c.open_arbitration(page)
        # ===== 处理-理赔线 =====
        row = c.find_row(page, wb, tabs=("待处理(",))
        assert row.count(), "!! 找不到目标行"
        r = c.click_row_btn(page, wb, "处理")
        assert r == "clicked", f"!! 处理按钮: {r}"
        page.wait_for_timeout(8000)
        c.shot(page, "step7_claim_open.png")
        page.evaluate("""()=>{
          const d=Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
          const t=Array.from(d.querySelectorAll('.el-tabs__item')).find(x=>x.textContent.trim().includes('理赔处理'));
          if(t)t.click();
        }""")
        page.wait_for_timeout(2500)
        ok1 = c.fill_fee_and_pass(page, "理赔处理", amount="20")
        print(f"[理赔处理] {'✅' if ok1 else '!!'}")
        # ===== 审核-理赔线 =====
        page.wait_for_timeout(3000)
        c.click_subtab(page, "待处理(")
        page.wait_for_timeout(3000)
        row = page.locator("tbody tr").filter(has_text=wb).first
        if row.count() == 0:
            c.click_subtab(page, "处理中(")
            page.wait_for_timeout(4000)
            row = page.locator("tbody tr").filter(has_text=wb).first
        assert row.count(), "!! 审核阶段找不到行"
        r = c.click_row_btn(page, wb, "审核")
        assert r == "clicked", f"!! 审核按钮: {r}"
        page.wait_for_timeout(6000)
        c.shot(page, "step8_claim_audit_open.png")
        # 切理赔审核tab
        page.evaluate("""()=>{
          const d=Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0);
          const dd=d[d.length-1];
          const t=Array.from(dd.querySelectorAll('.el-tabs__item')).find(x=>x.textContent.trim().includes('理赔审核'));
          if(t)t.click();
        }""")
        page.wait_for_timeout(2000)
        ok2 = c.submit_audit(page, "理赔审核")
        stat = c.row_status(page, wb)
        print(f"[理赔审核] 状态: {stat[:220]}")
        ok = ok1 and ok2 and "待申诉" in stat
        print(f"[双线] {'✅ 双线=待申诉/待申诉, 进入120H申诉窗口' if ok else '!! 请核对'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
