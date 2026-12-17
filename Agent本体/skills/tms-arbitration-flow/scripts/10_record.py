# -*- coding: utf-8 -*-
"""步骤1: 录单(青浦一级网点CS视角) - 智能填写+路由方案+抓12位单号"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
c = import_module("00_common")

RECORD_URL = "http://jt-ll.test.ztoeco.com/app/#/Waybill/SiteRecord"
SENDER = "鲸小宝，18888888888，上海市青浦区华志路1566号"
RECEIVER = "测试收件人，13900000002，上海市青浦区诸光路1588弄"

def smart_fill(page, addr):
    ta = page.locator("textarea").last
    ta.click(); ta.fill(addr)
    page.get_by_text("识别", exact=True).last.click(timeout=8000)
    page.wait_for_timeout(2500)

def run():
    p, b, page = c.launch()
    try:
        org = c.login(page)
        assert c.ORG_DECLARE in org, f"!! 必须在 {c.ORG_DECLARE} 组织录单, 当前: {org}"
        page.goto(RECORD_URL, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_selector("text=录运单", timeout=60000); page.wait_for_timeout(6000)
        # 智能填写 寄件/收件
        page.get_by_text("智能填写", exact=True).nth(1).click(timeout=8000); page.wait_for_timeout(1000)
        smart_fill(page, SENDER)
        page.get_by_text("智能填写", exact=True).first.click(timeout=8000); page.wait_for_timeout(1000)
        smart_fill(page, RECEIVER)
        # 物品名称
        item = page.locator(".el-form-item:has-text('物品名称') input").first
        item.click(); item.fill("自动化仲裁测试货物")
        # 物品类型/包装类型(下拉选第一个可见项)
        for lname in ["物品类型", "包装类型"]:
            fi = page.locator(f".el-form-item:has-text('{lname}')").first
            fi.scroll_into_view_if_needed(); page.wait_for_timeout(300)
            fi.locator("input").first.click(force=True); page.wait_for_timeout(1200)
            page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0}); if(els[0])els[0].click()}""")
            page.wait_for_timeout(500)
        # 数字字段(JS setter)
        for label, val in [("实际重量","3"), ("总体积","0.01"), ("总件数","1")]:
            page.evaluate("""([label, val])=>{
              const fi = Array.from(document.querySelectorAll('.el-form-item')).filter(e=>e.textContent.includes(label)&&e.querySelectorAll('input').length)[0];
              if(!fi) return;
              const inp = Array.from(fi.querySelectorAll('input')).find(i=>!i.disabled&&!i.readOnly);
              if(!inp) return;
              inp.focus();
              const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
              setter.call(inp, val);
              inp.dispatchEvent(new Event('input',{bubbles:true}));
              inp.dispatchEvent(new Event('change',{bubbles:true}));
            }""", [label, val])
        # 保价=否
        page.evaluate("""()=>{const bs=Array.from(document.querySelectorAll('.el-form-item')).filter(e=>e.textContent.includes('是否保价'))[0]; const rs=bs.querySelectorAll('label.el-radio'); if(rs[1])rs[1].click()}""")
        page.wait_for_timeout(600)
        # 路由方案(必填! 找含'路由'的区块点第一个可选元素)
        page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('*')).filter(e=>e.childElementCount===0&&e.textContent.trim()&&e.textContent.trim().length<25&&e.offsetParent!==null&&e.textContent.includes('路由')); const lbl=els[0]; if(!lbl)return; let box=lbl.parentElement; for(let i=0;i<6&&box;i++){const btn=Array.from(box.querySelectorAll('button,.el-radio,.el-select__wrapper,tr,[class*=select],[class*=option]')).filter(e=>e.offsetParent!==null)[0]; if(btn){btn.click();return} box=box.parentElement}}""")
        page.wait_for_timeout(1500)
        c.shot(page, "step1_record_filled.png")
        # 保存
        page.evaluate("""()=>{const btns=Array.from(document.querySelectorAll('button')).filter(b=>b.offsetParent!==null&&b.textContent.trim()==='保存'); btns[btns.length-1].click()}""")
        page.wait_for_timeout(8000)
        # 抓单号(12位8开头)
        wb = page.evaluate("""()=>{const inp=document.querySelector('input[placeholder="录单保存后生成单号"]'); return inp?inp.value:null}""")
        c.shot(page, "step1_record_saved.png")
        print(f"[录单] 新运单号: {wb}")
        if wb and len(wb) == 12 and wb.startswith("8"):
            c.write_waybill(wb)
            print(f"[录单] ✅ 已写入 current_waybill.txt")
            return True
        print("[录单] !! 单号异常(应12位8开头)")
        return False
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    sys.exit(0 if run() else 1)
