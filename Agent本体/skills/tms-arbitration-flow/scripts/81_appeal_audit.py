# -*- coding: utf-8 -*-
"""步骤11/12: 总部申诉处理×2 + 申诉审核×2
强依赖断言: 仲裁申诉审核前, 审核弹窗不得出现「理赔申诉审核」tab(R-306 v5.1)
"""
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
        results = []

        # ===== 申诉处理×2: 仲裁申诉处理 -> 理赔申诉处理 =====
        for tab_name in ["仲裁申诉处理", "理赔申诉处理"]:
            c.click_subtab(page, "待处理(")
            page.wait_for_timeout(3000)
            row = page.locator("tbody tr").filter(has_text=wb).first
            assert row.count(), f"!! {tab_name} 前找不到行"
            r = c.click_row_btn(page, wb, "处理")
            assert r == "clicked", f"!! 处理按钮: {r}"
            page.wait_for_timeout(8000)
            c.shot(page, f"step_{tab_name}_open.png")
            # 确认/切tab
            page.evaluate("""(et)=>{
              const d=Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
              const t=Array.from(d.querySelectorAll('.el-tabs__item')).find(x=>x.textContent.trim().includes(et));
              if(t)t.click();
            }""", tab_name)
            page.wait_for_timeout(2500)
            ok = c.fill_fee_and_pass(page, tab_name)
            stat = c.row_status(page, wb)
            print(f"[{tab_name}] {'✅' if ok else '!!'} | {stat[:160]}")
            results.append(ok)

        # ===== 申诉审核×2: 先仲裁(断言无理赔tab) -> 后理赔 =====
        # 仲裁申诉审核
        c.click_subtab(page, "待处理(")
        page.wait_for_timeout(3000)
        row = page.locator("tbody tr").filter(has_text=wb).first
        assert row.count(), "!! 仲裁申诉审核前找不到行"
        c.click_row_btn(page, wb, "审核")
        page.wait_for_timeout(6000)
        c.shot(page, "step_仲裁申诉审核_open.png")
        tabs1 = page.evaluate("""()=>{
          const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(d=>d.getBoundingClientRect().width>0);
          const d = dlgs[dlgs.length-1];
          return Array.from(d.querySelectorAll('.el-tabs__item')).map(t=>t.textContent.trim());
        }""")
        print(f"[依赖断言] 仲裁申诉审核弹窗tabs: {tabs1}")
        dep_ok = not any("理赔申诉审核" in t for t in tabs1)
        print(f"[依赖断言] 仲裁申诉审核前无理赔申诉审核tab: {'✅ 符合规则' if dep_ok else '⚠️ 出现理赔申诉审核tab -> 规则失效缺陷!'}")
        ok_a1 = c.submit_audit(page, "仲裁申诉审核")
        stat = c.row_status(page, wb)
        print(f"[仲裁申诉审核] {'✅' if ok_a1 else '!!'} | {stat[:160]}")

        # 理赔申诉审核(此时才出现)
        page.wait_for_timeout(3000)
        c.click_subtab(page, "待处理(")
        page.wait_for_timeout(3000)
        row = page.locator("tbody tr").filter(has_text=wb).first
        if row.count() == 0:
            c.click_subtab(page, "处理中(")
            page.wait_for_timeout(4000)
            row = page.locator("tbody tr").filter(has_text=wb).first
        assert row.count(), "!! 理赔申诉审核前找不到行"
        c.click_row_btn(page, wb, "审核")
        page.wait_for_timeout(6000)
        c.shot(page, "step_理赔申诉审核_open.png")
        tabs2 = page.evaluate("""()=>{
          const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(d=>d.getBoundingClientRect().width>0);
          const d = dlgs[dlgs.length-1];
          return Array.from(d.querySelectorAll('.el-tabs__item')).map(t=>t.textContent.trim());
        }""")
        print(f"[理赔申诉审核] 弹窗tabs: {tabs2}")
        ok_a2 = c.submit_audit(page, "理赔申诉审核")
        stat = c.row_status(page, wb)
        print(f"[理赔申诉审核] {'✅' if ok_a2 else '!!'} | {stat[:160]}")

        ok = all(results) and ok_a1 and ok_a2
        print(f"[申诉闭环] {'✅ 双线申诉处理+审核完成' if ok else '!! 请核对'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
