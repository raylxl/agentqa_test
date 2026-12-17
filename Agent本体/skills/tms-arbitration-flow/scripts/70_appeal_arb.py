# -*- coding: utf-8 -*-
"""步骤9/10: 双线申诉 - 仲裁申诉(上海分拨中心/责任网点) + 理赔申诉(青浦CS/申报网点)
申诉入口: 品控工作台(操作)-仲裁-仲裁管理-待处理 行内【申诉】
弹窗按组织角色自动定位tab(责任网点=仲裁申诉, 申报网点=理赔申诉)
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

def appeal(page, wb, org, expect_tab):
    assert c.switch_org(page, org), f"!! 切 {org} 失败"
    c.open_arbitration(page)
    row = c.find_row(page, wb, tabs=("待处理(",))
    assert row.count(), f"!! {org} 待处理无目标行"
    r = c.click_row_btn(page, wb, "申诉")
    assert r == "clicked", f"!! 申诉按钮: {r}"
    page.wait_for_timeout(6000)
    c.shot(page, f"step_{expect_tab}_open.png")
    tab = page.evaluate("""()=>{
      const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(d=>d.getBoundingClientRect().width>0);
      const d = dlgs[dlgs.length-1];
      const t = d.querySelector('.el-tabs__item.is-active');
      return t ? t.textContent.trim() : 'none';
    }""")
    print(f"[{expect_tab}] 弹窗tab: {tab}")
    assert expect_tab in tab, f"!! 期望tab {expect_tab}, 实际 {tab}"
    return c.submit_appeal(page, expect_tab)

def run():
    wb = c.read_waybill()
    assert wb, "!! 无单号"
    p, b, page = c.launch()
    try:
        c.login(page)
        # 仲裁申诉: 责任网点
        ok1 = appeal(page, wb, c.ORG_DUTY, "仲裁申诉")
        stat1 = c.row_status(page, wb)
        print(f"[仲裁申诉] 状态: {stat1[:200]}")
        # 理赔申诉: 申报网点
        ok2 = appeal(page, wb, c.ORG_DECLARE, "理赔申诉")
        stat2 = c.row_status(page, wb)
        print(f"[理赔申诉] 状态: {stat2[:200]}")
        ok = ok1 and ok2 and "待申诉处理" in stat2
        print(f"[申诉] {'✅ 双线=待申诉处理/待申诉处理' if ok else '!! 请核对'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
