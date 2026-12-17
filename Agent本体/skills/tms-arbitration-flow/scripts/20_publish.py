# -*- coding: utf-8 -*-
"""步骤2: 发布0604仲裁(青浦CS视角) - 带出运单+责任网点+子单+金额+发布"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

def run():
    wb = c.read_waybill()
    assert wb, "!! 无单号, 先跑 10_record.py"
    p, b, page = c.launch()
    try:
        org = c.login(page)
        assert c.ORG_DECLARE in org, f"!! 发布仲裁须在 {c.ORG_DECLARE}, 当前: {org}"
        c.open_arbitration(page)
        # 【发布】按钮
        page.get_by_role("button", name="发布").first.click(timeout=15000)
        page.wait_for_timeout(4000)
        # 滚动找 0604 卡片
        target = None
        for _ in range(10):
            page.mouse.wheel(0, 500); page.wait_for_timeout(700)
            cc = page.get_by_text("0604", exact=False)
            for j in range(cc.count()):
                el = cc.nth(j)
                try:
                    if el.is_visible(): target = el; break
                except Exception: continue
            if target: break
        assert target, "!! 找不到0604卡片"
        target.scroll_into_view_if_needed(); page.wait_for_timeout(600)
        target.hover(); page.wait_for_timeout(1800)
        page.get_by_text("去申报", exact=False).last.click(timeout=10000)
        page.wait_for_timeout(3000)
        ack = page.get_by_text("我已知晓", exact=False)
        if ack.count():
            ack.first.click(timeout=8000); page.wait_for_timeout(4000)
        c.shot(page, "step2_declare_form.png")
        # 运单号(带出申报网点/子单)
        r = c.set_input_value(page, "运单号", wb)
        page.evaluate("""(wb)=>{
          const dlg = Array.from(document.querySelectorAll('.el-overlay-dialog, .el-drawer, [role=dialog]')).find(d=>d.getBoundingClientRect().width>0) || document;
          const fi = Array.from(dlg.querySelectorAll('.el-form-item')).filter(e=>e.textContent.includes('运单号')&&e.querySelectorAll('input').length)[0];
          const inp = Array.from(fi.querySelectorAll('input')).find(i=>!i.disabled&&!i.readOnly);
          inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        }""", wb)
        page.wait_for_timeout(5000)
        print(f"[发布] 运单号回填: {r}")
        # 责任网点: vxe-pulldown 表格下拉, 搜 300002
        dlg = page.locator(".el-overlay-dialog, .el-drawer").locator("visible=true").last
        fi = dlg.locator(".el-form-item").filter(has_text="责任网点").first
        fi.scroll_into_view_if_needed(); page.wait_for_timeout(300)
        fi.locator(".vxe-pulldown--content .el-select__wrapper").click(timeout=10000)
        page.wait_for_timeout(2500)
        page.keyboard.type("300002", delay=80)
        page.wait_for_timeout(3500)
        hit = False
        for _ in range(2):
            rows = page.locator(".vxe-table--body-row, .vxe-table--row, [class*=vxe-table] tr")
            for k in range(rows.count()):
                try:
                    it = rows.nth(k)
                    if not it.is_visible(): continue
                    txt = it.inner_text().replace("\n", " ")
                    if "300002" in txt and c.ORG_DUTY in txt:
                        it.click(timeout=6000); hit = True; break
                except Exception: continue
            if hit: break
            page.wait_for_timeout(1500)
        print(f"[发布] 责任网点: {'OK' if hit else 'FAIL'}")
        # 实际物品类型(下拉第一项)
        it_fi = dlg.locator(".el-form-item").filter(has_text="实际物品类型").first
        it_fi.locator(".el-select__wrapper").first.click(timeout=10000)
        page.wait_for_timeout(2000)
        page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0}); if(els[0])els[0].click()}""")
        # 仲裁子单列表(运单+0001)
        sub_fi = dlg.locator(".el-form-item").filter(has_text="仲裁子单列表").first
        sub_fi.locator(".el-select__wrapper").first.click(timeout=10000)
        page.wait_for_timeout(2500)
        c.shot(page, "step2_sub_open.png")
        spick = page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('.el-select-dropdown__item, .vxe-table--body-row')).filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0}); if(els.length){els[0].click(); return els[0].innerText.slice(0,30)} return null}""")
        print(f"[发布] 子单: {spick or 'FAIL'}")
        # 金额+理由
        c.set_input_value(page, "货物价值", "100")
        c.set_input_value(page, "索赔金额", "50")
        page.evaluate("""()=>{
          const tas = Array.from(document.querySelectorAll('textarea')).filter(t=>t.offsetParent!==null && t.getBoundingClientRect().height>0);
          const ta = tas[tas.length-1];
          ta.focus();
          const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;
          setter.call(ta, '自动化测试申报：0604货物破损仲裁（全流程回归）');
          ta.dispatchEvent(new Event('input',{bubbles:true}));
        }""")
        page.wait_for_timeout(1200)
        c.shot(page, "step2_filled_all.png")
        # 发布
        reqs = []
        page.on("response", lambda r: reqs.append((r.url.split('/')[-1], r.status)) if r.request.method=="POST" and "qcms" in r.url else None)
        page.evaluate("""()=>{
          const dlg = Array.from(document.querySelectorAll('.el-overlay-dialog, .el-drawer, [role=dialog]')).find(d=>d.getBoundingClientRect().width>0);
          const btns = Array.from((dlg||document).querySelectorAll('button')).filter(b=>b.getBoundingClientRect().width>0 && b.textContent.trim()==='发布');
          btns[btns.length-1].click();
        }""")
        page.wait_for_timeout(10000)
        c.shot(page, "step2_pub_result.png")
        errs = page.evaluate("""()=>Array.from(document.querySelectorAll('.el-form-item__error')).filter(e=>e.getBoundingClientRect().width>0).map(e=>e.textContent.trim())""")
        print(f"[发布] 校验错误: {errs[:8]}")
        print(f"[发布] POST: {reqs[-3:]}")
        # 状态断言: 列表新增行=待协商
        c.click_subtab(page, "全部")
        body = page.locator("body").inner_text()
        ok = wb in body and "待协商" in body
        print(f"[发布] {'✅ 发布成功' if ok else '!! 需人工核对'} | {c.row_status(page, wb)[:200]}")
        return ok
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
