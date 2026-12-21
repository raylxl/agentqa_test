# -*- coding: utf-8 -*-
"""步骤13: 终态校验 - 全部列表 双线=已完结/已完结"""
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
        c.click_subtab(page, "全部")
        page.wait_for_timeout(5000)
        row = page.locator("tbody tr").filter(has_text=wb).first
        if row.count() == 0:
            # 已完结页签
            c.click_subtab(page, "已完结")
            page.wait_for_timeout(5000)
            row = page.locator("tbody tr").filter(has_text=wb).first
        assert row.count(), "!! 全部/已完结列表都找不到行"
        stat = row.evaluate("r=>r.innerText.replace(/\\n/g,' | ')")
        print(f"[终态] {stat[:300]}")
        c.shot(page, "step13_final_state.png")
        # 断言: 行内出现两个'已完结'
        n = stat.count("已完结")
        ok = n >= 2
        print(f"[终态] {'✅ 双线已完结/已完结, 全流程闭环!' if ok else f'!! 已完结出现{n}次, 请核对'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
