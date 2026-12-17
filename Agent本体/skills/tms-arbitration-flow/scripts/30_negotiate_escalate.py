# -*- coding: utf-8 -*-
"""步骤3: 协商+升级总部(青浦CS视角) -> 生成ZC编号, 状态待协商->待处理"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

def run():
    wb = c.read_waybill()
    assert wb, "!! 无单号"
    p, b, page = c.launch()
    try:
        org = c.login(page)
        assert c.ORG_DECLARE in org, f"!! 须在 {c.ORG_DECLARE}, 当前: {org}"
        c.open_arbitration(page)
        row = c.find_row(page, wb)
        assert row.count(), "!! 找不到目标行"
        # 行内【协商】
        r = c.click_row_btn(page, wb, "协商")
        print(f"[协商] 点击: {r}")
        page.wait_for_timeout(6000)
        c.shot(page, "step3_negotiate_panel.png")
        # 面板内【升级总部】
        up = page.evaluate("""()=>{
          const btns = Array.from(document.querySelectorAll('button')).filter(b=>b.getBoundingClientRect().width>0 && b.textContent.includes('升级总部'));
          if(!btns.length) return 'no-btn';
          btns[0].click(); return 'clicked';
        }""")
        print(f"[升级] 点击: {up}")
        page.wait_for_timeout(3000)
        # 确认弹窗(如有)
        page.evaluate("""()=>{const mbs=Array.from(document.querySelectorAll('.el-overlay-message-box,.el-message-box')).filter(m=>m.getBoundingClientRect().width>0); if(mbs.length){const b=Array.from(mbs[0].querySelectorAll('button')).find(b=>/确定|确认/.test(b.textContent)); if(b)b.click()}}""")
        page.wait_for_timeout(6000)
        c.shot(page, "step3_escalated.png")
        stat = c.row_status(page, wb)
        print(f"[升级] 状态: {stat[:200]}")
        ok = "待处理" in stat
        print(f"[升级] {'✅ 已升级(待处理)' if ok else '!! 请核对'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
