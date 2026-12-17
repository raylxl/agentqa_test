# -*- coding: utf-8 -*-
"""步骤5: 总部处理-仲裁线(有责+三级级联+金额+意见+处理通过) -> 仲裁线待审核"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

def run(expect_tab="仲裁处理"):
    wb = c.read_waybill()
    assert wb, "!! 无单号"
    p, b, page = c.launch()
    try:
        c.login(page)
        assert c.switch_org(page, c.ORG_HQ), "!! 切总部失败"
        c.open_arbitration(page)
        row = c.find_row(page, wb, tabs=("待处理(",))
        assert row.count(), "!! 待处理列表无目标行"
        r = c.click_row_btn(page, wb, "处理")
        assert r == "clicked", f"!! 处理按钮: {r}"
        page.wait_for_timeout(8000)
        c.shot(page, f"step5_{expect_tab}_open.png")
        # 确认/切tab
        tab = page.evaluate("""()=>{const d=Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0]; const t=d.querySelector('.el-tabs__item.is-active'); return t?t.textContent.trim():'none'}""")
        print(f"[处理] 当前tab: {tab}")
        if expect_tab not in tab:
            page.evaluate("""(et)=>{
              const d=Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
              const t=Array.from(d.querySelectorAll('.el-tabs__item')).find(x=>x.textContent.trim().includes(et));
              if(t)t.click();
            }""", expect_tab)
            page.wait_for_timeout(2500)
        ok = c.fill_fee_and_pass(page, expect_tab)
        stat = c.row_status(page, wb)
        print(f"[处理] 状态: {stat[:220]}")
        print(f"[处理] {'✅ 处理通过' if ok else '!! 失败(检查级联是否选完整)'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
