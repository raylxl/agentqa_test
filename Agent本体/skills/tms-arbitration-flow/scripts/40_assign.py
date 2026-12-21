# -*- coding: utf-8 -*-
"""步骤4: 总部分配(总部视角) - 分配管理->勾选->分配->处理人=牛贺"""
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
        # 分配管理tab(总部视角才有)
        tabs_loc = page.get_by_text("分配管理", exact=False)
        clicked = False
        for ti in range(tabs_loc.count()):
            t_el = tabs_loc.nth(ti)
            try:
                if t_el.is_visible():
                    t_el.click(timeout=10000); clicked = True; break
            except Exception: continue
        assert clicked, "!! 找不到分配管理tab(须总部视角)"
        page.wait_for_timeout(6000)
        c.shot(page, "step4_assign_tab.png")
        # 待分配子页签找行
        row = c.find_row(page, wb, tabs=("待分配", "全部"))
        assert row.count(), "!! 待分配列表无目标行"
        row.locator("input[type=checkbox], .el-checkbox").first.click(timeout=8000)
        page.wait_for_timeout(1500)
        # 【分配】按钮
        assign_btn = page.get_by_role("button", name="分配")
        if assign_btn.count() == 0:
            assign_btn = page.get_by_text("分配", exact=True)
        assign_btn.first.click(timeout=10000)
        page.wait_for_timeout(3000)
        c.shot(page, "step4_assign_dialog.png")
        # 客服名称下拉 -> 选处理人
        page.evaluate("""()=>{
          const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog], .el-drawer')).filter(d=>d.getBoundingClientRect().width>0);
          const d = dlgs[dlgs.length-1];
          const sel = d.querySelector('.el-select__wrapper, .el-select');
          if(sel) sel.click();
        }""")
        page.wait_for_timeout(2000)
        hit = page.evaluate("""(name)=>{
          const opts = Array.from(document.querySelectorAll('.el-select-dropdown__item, .vxe-table--body-row, li')).filter(e=>e.getBoundingClientRect().width>0 && e.textContent.includes(name));
          if(!opts.length) return 'no-option';
          opts[0].click(); return 'picked';
        }""", c.HANDLER)
        print(f"[分配] 处理人: {hit}")
        page.wait_for_timeout(1500)
        # 确认
        done = page.evaluate("""()=>{
          const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog], .el-drawer')).filter(d=>d.getBoundingClientRect().width>0);
          const d = dlgs[dlgs.length-1];
          const btns = Array.from(d.querySelectorAll('button')).filter(b=>b.getBoundingClientRect().width>0 && /确定|确认|保存|分配/.test(b.textContent));
          if(!btns.length) return 'no-btn';
          btns[btns.length-1].click(); return 'confirmed';
        }""")
        print(f"[分配] 确认: {done}")
        page.wait_for_timeout(6000)
        c.shot(page, "step4_result.png")
        # 断言: 已分配列表见行
        ok = False
        for kw in ["已分配", "全部"]:
            c.click_subtab(page, kw)
            row = page.locator("tbody tr").filter(has_text=wb).first
            if row.count():
                stat = row.evaluate("r=>r.innerText.replace(/\\n/g,' | ')")
                ok = c.HANDLER in stat
                print(f"[分配] {kw}: {stat[:200]}")
                break
        print(f"[分配] {'✅ 已分配给' + c.HANDLER if ok else '!! 请核对'}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
