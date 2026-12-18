# -*- coding: utf-8 -*-
"""网点录单一键脚本(品控全流程公共前置)
产出: ../current_waybill.txt (12位8开头运单号) + evidence/ 截图
用法:
  python record_waybill.py                          # 默认测试地址簿
  python record_waybill.py --sender "张三，138..."   # 自定义寄件人
  python record_waybill.py --receiver "李四，139..." # 自定义收件人
依赖: TMS_TOKEN 环境变量; 复用 tms-arbitration-flow/scripts/00_common.py
"""
import sys, os, argparse, importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
ARB_SCRIPTS = os.path.join(os.path.dirname(os.path.dirname(HERE)), "tms-arbitration-flow", "scripts")
COMMON = os.path.join(ARB_SCRIPTS if os.path.isdir(ARB_SCRIPTS) else HERE, "00_common.py")
assert os.path.exists(COMMON), f"!! 找不到 00_common.py: {COMMON} (需与 tms-arbitration-flow skill 同装)"
_spec = importlib.util.spec_from_file_location("tms_common", COMMON)
c = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(c)

RECORD_URL = "http://jt-ll.test.ztoeco.com/app/#/Waybill/SiteRecord"
DEFAULT_SENDER = "鲸小宝，18888888888，上海市青浦区华志路1566号"
DEFAULT_RECEIVER = "测试收件人，13900000002，上海市青浦区诸光路1588弄"

def smart_fill(page, addr):
    """智能填写: 文本域+点【识别】自动解析回填"""
    ta = page.locator("textarea").last
    ta.click(); ta.fill(addr)
    page.get_by_text("识别", exact=True).last.click(timeout=8000)
    page.wait_for_timeout(2500)

def fill_select_first(page, lname):
    """el-select 下拉: force点input -> 点第一个可见选项"""
    fi = page.locator(f".el-form-item:has-text('{lname}')").first
    fi.scroll_into_view_if_needed(); page.wait_for_timeout(300)
    fi.locator("input").first.click(force=True)
    page.wait_for_timeout(1200)
    return page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('.el-select-dropdown__item'))
      .filter(e=>e.offsetParent!==null);
      if(!els.length) return 'no-options';
      els[0].click(); return els[0].textContent.trim()}""")

def fill_number(page, label, val):
    """数字字段: JS value-setter + input/change 双事件(绕过Vue拦截)"""
    return page.evaluate("""([label, val])=>{
      const fi = Array.from(document.querySelectorAll('.el-form-item'))
        .filter(e=>e.textContent.includes(label)&&e.querySelectorAll('input').length)[0];
      if(!fi) return 'no-field';
      const inp = Array.from(fi.querySelectorAll('input')).find(i=>!i.disabled&&!i.readOnly);
      if(!inp) return 'no-input';
      inp.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      setter.call(inp, val);
      inp.dispatchEvent(new Event('input',{bubbles:true}));
      inp.dispatchEvent(new Event('change',{bubbles:true}));
      return 'ok';
    }""", [label, val])

def pick_route(page):
    """路由方案(必填,SOP未记载): 从'路由'文本向上找容器点第一个可选元素"""
    page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('*'))
      .filter(e=>e.childElementCount===0&&e.textContent.trim()&&e.textContent.trim().length<25
        &&e.offsetParent!==null&&e.textContent.includes('路由'));
      const lbl=els[0]; if(!lbl)return 'no-label';
      let box=lbl.parentElement;
      for(let i=0;i<6&&box;i++){
        const btn=Array.from(box.querySelectorAll('button,.el-radio,.el-select__wrapper,tr,[class*=select],[class*=option]'))
          .filter(e=>e.offsetParent!==null)[0];
        if(btn){btn.click();return 'ok'}
        box=box.parentElement}
      return 'no-target'}""")
    page.wait_for_timeout(1500)

def run(sender, receiver):
    p, b, page = c.launch()
    try:
        org = c.login(page)
        assert c.ORG_DECLARE in org, f"!! 录单须在 {c.ORG_DECLARE} 组织(录单组织=申报组织), 当前: {org}"
        page.goto(RECORD_URL, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_selector("text=录运单", timeout=60000); page.wait_for_timeout(6000)
        print("[录单] 页面就绪")
        # 1. 智能填写 寄件(第2个)/收件(第1个)
        page.get_by_text("智能填写", exact=True).nth(1).click(timeout=8000); page.wait_for_timeout(1000)
        smart_fill(page, sender)
        page.get_by_text("智能填写", exact=True).first.click(timeout=8000); page.wait_for_timeout(1000)
        smart_fill(page, receiver)
        print("[录单] 寄件/收件 已识别回填")
        # 2. 物品名称
        item = page.locator(".el-form-item:has-text('物品名称') input").first
        item.click(); item.fill("自动化测试货物")
        # 3. 物品类型/包装类型
        for lname in ["物品类型", "包装类型"]:
            r = fill_select_first(page, lname)
            print(f"[录单] {lname}: {r}")
            page.wait_for_timeout(500)
        # 4. 数字字段
        for label, val in [("实际重量","3"), ("总体积","0.01"), ("总件数","1")]:
            r = fill_number(page, label, val)
            if r != "ok":
                print(f"[录单] ⚠️ {label}: {r}")
            page.wait_for_timeout(300)
        # 5. 保价=否
        page.evaluate("""()=>{const bs=Array.from(document.querySelectorAll('.el-form-item'))
          .filter(e=>e.textContent.includes('是否保价'))[0];
          const rs=bs.querySelectorAll('label.el-radio'); if(rs[1])rs[1].click()}""")
        page.wait_for_timeout(600)
        # 6. 路由方案(必填!)
        pick_route(page)
        print("[录单] 路由方案 已选")
        c.shot(page, "record_filled.png")
        # 7. 保存(同名按钮取最后一个)
        page.evaluate("""()=>{const btns=Array.from(document.querySelectorAll('button'))
          .filter(b=>b.offsetParent!==null&&b.textContent.trim()==='保存');
          btns[btns.length-1].click()}""")
        page.wait_for_timeout(8000)
        c.shot(page, "record_after_save.png")
        # 校验错误检查
        errs = page.evaluate("""()=>Array.from(document.querySelectorAll('.el-form-item__error, .el-message--error'))
          .filter(e=>e.offsetParent!==null).map(e=>e.textContent.trim())""")
        if errs:
            print(f"[录单] ⚠️ 校验错误: {errs[:8]}")
        # 8. 抓单号(12位8开头)
        wb = page.evaluate("""()=>{const inp=document.querySelector('input[placeholder="录单保存后生成单号"]');
          return inp?inp.value:null}""")
        if wb and len(wb) == 12 and wb.startswith("8"):
            c.write_waybill(wb)
            print(f"[录单] ✅ 成功 运单号={wb} (已写 current_waybill.txt)")
            return True
        print(f"[录单] ❌ 单号异常: {wb} (应12位8开头). 看截图 record_after_save.png")
        return False
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--sender", default=DEFAULT_SENDER)
    ap.add_argument("--receiver", default=DEFAULT_RECEIVER)
    a = ap.parse_args()
    sys.exit(0 if run(a.sender, a.receiver) else 1)
