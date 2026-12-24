# -*- coding: utf-8 -*-
"""网点录单一键脚本(品控全流程公共前置)
产出: ../current_waybill.txt (12位8开头运单号) + evidence/ 截图
用法:
  python record_waybill.py                          # 默认测试地址簿(青浦一级网点)
  python record_waybill.py --sender "张三，138..."   # 自定义寄件人(智能填写)
  python record_waybill.py --receiver "李四，139..." # 自定义收件人(智能填写)
  python record_waybill.py --org 220303 --sender-row 陆潇雷 --receiver-row 杭州测试收件 --dest 220309
        # 按机构录单(先 changeOrg 切寄件网点) + 地址簿选人 + 自选目的网点
        # 前提: 当前 token 账号有 --org 网点权限; --dest 对应计划路由存在(否则报 40001 无可用路由)
依赖: TMS_TOKEN 环境变量; 复用 tms-arbitration-flow/scripts/00_common.py
实测台账: ../references/机构与路由实测台账.md
"""
import argparse, importlib.util, json, os, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ARB_SCRIPTS = os.path.join(os.path.dirname(os.path.dirname(HERE)), "tms-arbitration-flow", "scripts")
COMMON = os.path.join(ARB_SCRIPTS if os.path.isdir(ARB_SCRIPTS) else HERE, "00_common.py")
assert os.path.exists(COMMON), f"!! 找不到 00_common.py: {COMMON} (需与 tms-arbitration-flow skill 同装)"
_spec = importlib.util.spec_from_file_location("tms_common", COMMON)
c = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(c)

GATEWAY = "http://gateway-ll.test.ztoeco.com"
RECORD_URL = "http://jt-ll.test.ztoeco.com/app/#/Waybill/SiteRecord"
DEFAULT_SENDER = "鲸小宝，18888888888，上海市青浦区华志路1566号"
DEFAULT_RECEIVER = "测试收件人，13900000002，上海市青浦区诸光路1588弄"

def change_org(code):
    """changeOrg 切寄件网点(录单页「寄件网点」= 登录组织, 页面不可改)."""
    req = urllib.request.Request(
        f"{GATEWAY}/uas/auth/changeOrg/{code}", data=b"{}", method="POST",
        headers={"Authorization": c.TOKEN, "Authtoken": c.TOKEN,
                 "Content-Type": "application/json", "client-Type": "pc",
                 "dataSource": "PC", "PlatformCode": "ZTOCC_PLATFORM_001"})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read().decode("utf-8", "replace")
    try:
        j = json.loads(body)
    except Exception:
        j = {"code": "?", "message": body[:200]}
    if str(j.get("code")) != "200":
        raise SystemExit(f"[录单] ❌ 切组织 {code} 失败: code={j.get('code')} "
                         f"msg={j.get('message') or j.get('msg')} (该账号可能无此网点权限)")

def content(page, timeout=45):
    """录单子应用渲染在 iframe(http://jt-ll.test.ztoeco.com/#/Waybill/SiteRecord)内;
    12-21 实测 evaluate 需在子帧上跑. 主页面直接渲染时回退 page.
    加载期间顺手关掉挡住页面的无关弹窗(如验收卷 el-dialog), 否则页面一直不渲染."""
    for _ in range(timeout):
        for fr in page.frames:
            try:
                n = fr.evaluate("""()=>{let n=0;
                  for(const d of document.querySelectorAll('.el-dialog')){
                    if(!(d.offsetParent || d.getClientRects().length)) continue;
                    if((d.innerText||'').includes('录运单')) continue;
                    const hb=d.querySelector('.el-dialog__headerbtn');
                    if(hb){hb.click(); n++;}
                  } return n;}""")
                if n:
                    print(f"[录单] 关闭挡路弹窗 x{n}")
            except Exception:
                pass
        try:
            if page.main_frame.evaluate("()=>document.querySelectorAll('.el-card.sender').length") > 0:
                return page
        except Exception:
            pass
        for fr in page.frames:
            if fr is page.main_frame or "#/Waybill/SiteRecord" not in (fr.url or ""):
                continue
            try:
                if fr.evaluate("()=>document.querySelectorAll('.el-card.sender').length") > 0:
                    return fr
            except Exception:
                continue
        page.wait_for_timeout(1000)
    print("[录单] ⚠️ 未找到 #/Waybill/SiteRecord 子帧, 回退主页面")
    return page

def open_smart(f, page, card_sel):
    """点卡片内「智能填写」打开识别弹窗"""
    r = f.evaluate("""(cs)=>{
      const c=document.querySelector('.el-card.'+cs);
      if(!c) return 'no-card';
      const el=[...c.querySelectorAll('.text,button,span,div')].find(x=>(x.innerText||'').trim()==='智能填写');
      if(!el) return 'no-btn';
      el.click(); return 'ok';
    }""", card_sel)
    if r != "ok":
        raise SystemExit(f"[录单] ❌ 打不开 {card_sel} 智能填写: {r}")
    page.wait_for_timeout(1300)

def smart_fill(page, addr):
    """智能填写: 文本域+点【识别】自动解析回填"""
    ta = page.locator("textarea").last
    ta.click(); ta.fill(addr)
    page.get_by_text("识别", exact=True).last.click(timeout=8000)
    page.wait_for_timeout(2500)

def dismiss_blind(f, page):
    """关掉「收件地址是盲区」提示框(若有)"""
    f.evaluate("""()=>{const vis=e=>!!(e.offsetParent||e.getClientRects().length);
      const mb=[...document.querySelectorAll('.el-message-box,.el-dialog')].filter(vis).find(d=>(d.innerText||'').includes('盲区'));
      if(mb){const b=[...mb.querySelectorAll('button')].find(x=>['取消','我知道了','确定','确认'].includes((x.innerText||'').trim())); if(b)b.click();}}""")
    page.wait_for_timeout(800)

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
      inp.blur();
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

def pick_vxe_row(f, page, card_sel, label, match, type_text=None):
    """地址簿/目的网点下拉(vxe-table): 点输入框 -> 可选过滤输入 -> 点命中行(真实鼠标)"""
    r = f.evaluate("""([cs, lb])=>{
      const card=document.querySelector(cs);
      if(!card) return 'no-card';
      const it=[...card.querySelectorAll('.el-form-item')].find(it=>{
        const l=it.querySelector('.el-form-item__label'); return l && (l.innerText||'').trim()===lb;});
      const inp=it?it.querySelector('input'):null;
      if(!inp) return 'no-input';
      inp.focus(); inp.click(); return 'ok';
    }""", [card_sel, label])
    if r != "ok":
        print(f"[录单] ⚠️ 找不到 {card_sel} {label}: {r}")
        return None
    page.wait_for_timeout(500)
    if type_text:
        page.keyboard.type(type_text, delay=70)
    page.wait_for_timeout(1600)
    row = f.evaluate("""(m)=>{
      const vis=e=>!!(e.offsetParent || e.getClientRects().length);
      const tbs=[...document.querySelectorAll('.vxe-table')].filter(vis);
      const tb=tbs.length?tbs[tbs.length-1]:null;
      if(!tb) return {err:'no-table'};
      const trs=[...tb.querySelectorAll('tbody tr')];
      const tr=trs.find(r=>(r.innerText||'').includes(m));
      if(!tr) return {err:'no-row', rows:trs.slice(0,5).map(r=>(r.innerText||'').replace(/\\s+/g,' ').slice(0,80))};
      tr.scrollIntoView({block:'center'});
      const rc=tr.getBoundingClientRect();
      return {x:rc.x+25, y:rc.y+rc.height/2, txt:(tr.innerText||'').replace(/\\s+/g,' ').slice(0,120)};
    }""", match)
    if row.get("err") or not row.get("txt"):
        print(f"[录单] ⚠️ {label} 下拉未命中「{match}」: {row}")
        return None
    page.mouse.click(row["x"], row["y"])
    page.wait_for_timeout(2000)
    return row

def check_self_pick(f, page):
    """收件卡片勾「自选」目的网点(勾完才能手选 目的网点). JS click 防浮层拦截"""
    r = f.evaluate("""()=>{
      const lab=[...document.querySelectorAll('.el-card.receive label.el-checkbox')]
        .find(l=>(l.innerText||'').trim()==='自选');
      if(!lab) return 'no-lab';
      if(!lab.className.includes('is-checked'))
        (lab.querySelector('.el-checkbox__inner')||lab).click();
      return 'clicked';
    }""")
    if r != "clicked":
        print(f"[录单] ⚠️ 未找到「自选」勾选框: {r}")
        return False
    page.wait_for_timeout(1200)
    ok = f.evaluate("""()=>{const lab=[...document.querySelectorAll('.el-card.receive label.el-checkbox')]
      .find(l=>(l.innerText||'').trim()==='自选');
      return !!lab && lab.className.includes('is-checked');}""")
    if not ok:
        print("[录单] ⚠️ 点了「自选」但未生效")
    return ok

def close_overlays(f, page):
    """关掉挡住点击的无关 el-dialog(如验收卷弹窗); 只点 headerbtns"""
    closed = f.evaluate("""()=>{let n=0;
      for(const d of document.querySelectorAll('.el-dialog')){
        const vis=!!(d.offsetParent || d.getClientRects().length);
        if(!vis || (d.innerText||'').includes('录运单')) continue;
        const hb=d.querySelector('.el-dialog__headerbtn');
        if(hb){hb.click(); n++;}
      }
      return n;}""")
    if closed:
        print(f"[录单] 关闭浮层弹窗 x{closed}")
        page.wait_for_timeout(1200)

def save_waybill(f, page, wait_s=60):
    """点保存 -> 等加载完成/处理确认弹窗/重试 -> 读运单号(运单号输入框/占位符/保存响应) """
    bodies = []
    def on_resp(resp):
        if "/waybills/web/waybill/save" in resp.url:
            try: bodies.append(resp.text()[:600])
            except Exception: bodies.append(f"status={resp.status}")
    page.on("response", on_resp)
    def read_wb():
        return f.evaluate("""()=>{
          const it=[...document.querySelectorAll('.el-form-item')].find(it=>{
            const l=it.querySelector('.el-form-item__label'); return l && (l.innerText||'').trim()==='运单号';});
          const a=it?it.querySelector('input'):null;
          if(a && a.value) return a.value;
          const p=document.querySelector('input[placeholder="录单保存后生成单号"]');
          return p && p.value ? p.value : '';
        }""")
    def wb_from_bodies():
        for body in bodies:
            try:
                res = str(json.loads(body).get("result") or "")
                if len(res) == 12 and res.startswith("8"):
                    return res
            except Exception:
                pass
        return ""
    def visible_errs():
        return f.evaluate("""()=>{const vis=e=>!!(e.offsetParent||e.getClientRects().length);
          return [...document.querySelectorAll('.el-form-item__error')].filter(vis)
            .map(e=>(e.innerText||'').trim()).filter(Boolean).slice(0,8);}""")
    wb = ""
    clicked = 0
    deadline = time.time() + wait_s
    while time.time() < deadline:
        wb = read_wb() or wb_from_bodies()
        if len(wb) == 12 and wb.startswith("8"):
            break
        if bodies:
            break
        btn = f.evaluate("""()=>{
          const vis=e=>!!(e.offsetParent || e.getClientRects().length);
          const btns=[...document.querySelectorAll('button')].filter(b=>vis(b)&&(b.innerText||'').trim()==='保存');
          const b=btns[btns.length-1];
          if(!b) return {err:'no-btn'};
          if(b.disabled) return {err:'disabled'};
          const rc=b.getBoundingClientRect();
          return {x:rc.x+rc.width/2, y:rc.y+rc.height/2};
        }""")
        if btn.get("x") is None:
            if btn.get("err") == "disabled":
                errs = visible_errs()
                if errs:
                    print(f"[录单] ⚠️ 校验未通过: {errs}")
                    break
                page.wait_for_timeout(2000)  # 保存中/加载遮罩: 等它完
                continue
            print(f"[录单] ⚠️ 保存按钮不可点: {btn.get('err')}")
            break
        if clicked >= 4:
            break
        page.mouse.click(btn["x"], btn["y"])
        clicked += 1
        page.wait_for_timeout(3000)
        for _ in range(8):
            d = f.evaluate("""()=>{
              const vis=e=>!!(e.offsetParent || e.getClientRects().length);
              const box=[...document.querySelectorAll('.el-message-box, .el-dialog')].filter(vis).pop();
              if(!box) return null;
              const txt=(box.innerText||'').replace(/\\s+/g,' ').slice(0,200);
              const b=[...box.querySelectorAll('button')].find(x=>['我知道了','确定','确认','继续','提交'].includes((x.innerText||'').trim()));
              if(!b) return {txt};
              const rc=b.getBoundingClientRect();
              return {txt, x:rc.x+rc.width/2, y:rc.y+rc.height/2};
            }""")
            if not d: break
            print(f"[录单] 弹窗: {d.get('txt','')[:80]}")
            if d.get("x") is None: break
            page.mouse.click(d["x"], d["y"])
            page.wait_for_timeout(2500)
    page.wait_for_timeout(2000)
    page.remove_listener("response", on_resp)
    if not wb:
        wb = wb_from_bodies()
    return wb, bodies

def run(sender, receiver, org=None, sender_row=None, receiver_row=None, dest=None):
    p, b, page = c.launch()
    try:
        org_now = c.login(page)
        if org:
            change_org(org)
            print(f"[录单] 已切寄件网点: {org} (登录时: {org_now})")
        else:
            assert c.ORG_DECLARE in org_now, f"!! 录单须在 {c.ORG_DECLARE} 组织(录单组织=申报组织), 当前: {org_now}"
        page.goto(RECORD_URL, wait_until="domcontentloaded", timeout=90000)
        f = content(page)
        f.wait_for_selector("text=录运单", timeout=60000); page.wait_for_timeout(6000)
        f.wait_for_selector(".el-card.sender", timeout=30000)
        close_overlays(f, page)
        print("[录单] 页面就绪 (寄件网点=%s)" % f.evaluate("""()=>{
          for(const it of document.querySelectorAll('.el-form-item')){
            const l=it.querySelector('.el-form-item__label');
            if(l && (l.innerText||'').trim()==='寄件网点'){const i=it.querySelector('input'); return i?i.value:'';}
          } return '';}"""))
        # 1. 寄件/收件: 地址簿选行(按机构实测路径) 或 智能填写(默认)
        if sender_row:
            row = pick_vxe_row(f, page, ".el-card.sender", "寄件人", sender_row, type_text=sender_row)
            print(f"[录单] 寄件人(地址簿): {row and row.get('txt', '')[:60]}")
        else:
            open_smart(f, page, "sender")
            smart_fill(f, sender)
        if receiver_row:
            row = pick_vxe_row(f, page, ".el-card.receive", "收件人", receiver_row)
            print(f"[录单] 收件人(地址簿): {row and row.get('txt', '')[:60]}")
        else:
            open_smart(f, page, "receive")
            smart_fill(f, receiver)
        dismiss_blind(f, page)
        close_overlays(f, page)
        print("[录单] 寄件/收件 已回填")
        # 1b. 自选目的网点
        if dest:
            assert check_self_pick(f, page), "勾不上「自选」"
            row = pick_vxe_row(f, page, ".el-card.receive", "目的网点", dest, type_text=dest)
            if not row:
                raise SystemExit("[录单] ❌ 目的网点未选中(常见原因: 该流向无计划路由)")
            shown = f.evaluate("""()=>{const it=[...document.querySelectorAll('.el-card.receive .el-form-item')]
              .find(it=>{const l=it.querySelector('.el-form-item__label'); return l&&(l.innerText||'').trim()==='目的网点';});
              const s=it?it.querySelector('.el-select__placeholder'):null; return s?(s.innerText||'').trim():'';}""")
            print(f"[录单] 目的网点(自选): {shown}")
        # 2. 物品名称
        item = f.locator(".el-form-item:has-text('物品名称') input").first
        item.click(); item.fill("自动化测试货物")
        # 3. 物品类型/包装类型
        for lname in ["物品类型", "包装类型"]:
            r = fill_select_first(f, lname)
            print(f"[录单] {lname}: {r}")
            page.wait_for_timeout(500)
        # 4. 数字字段
        for label, val in [("实际重量","3"), ("总体积","0.01"), ("总件数","1")]:
            r = fill_number(f, label, val)
            if r != "ok":
                print(f"[录单] ⚠️ {label}: {r}")
            page.wait_for_timeout(300)
        # 5. 保价=否
        f.evaluate("""()=>{const bs=Array.from(document.querySelectorAll('.el-form-item'))
          .filter(e=>e.textContent.includes('是否保价'))[0];
          const rs=bs.querySelectorAll('label.el-radio'); if(rs[1])rs[1].click()}""")
        page.wait_for_timeout(600)
        # 6. 路由方案(必填; 有可用计划路由才选得上)
        pick_route(f)
        print("[录单] 路由方案 已选")
        c.shot(page, "record_filled.png")
        # 7. 保存 + 抓单号(12位8开头)
        wb, bodies = save_waybill(f, page)
        c.shot(page, "record_after_save.png")
        errs = f.evaluate("""()=>{const vis=e=>!!(e.offsetParent||e.getClientRects().length);
          return Array.from(document.querySelectorAll('.el-form-item__error, .el-message--error'))
            .filter(vis).map(e=>e.textContent.trim());}""")
        if errs:
            print(f"[录单] ⚠️ 校验错误: {errs[:8]}")
        if not bodies and not wb:
            print("[录单] ⚠️ 未捕获 waybill/save 响应")
        if wb and len(wb) == 12 and wb.startswith("8"):
            c.write_waybill(wb)
            print(f"[录单] ✅ 成功 运单号={wb} (已写 current_waybill.txt)")
            return True
        print(f"[录单] ❌ 单号异常: {wb} (应12位8开头). 看截图 record_after_save.png; 保存响应={bodies[-1] if bodies else '无'}")
        return False
    finally:
        b.close(); p.stop()

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--sender", default=DEFAULT_SENDER)
    ap.add_argument("--receiver", default=DEFAULT_RECEIVER)
    ap.add_argument("--org", default=None, help="寄件网点机构编码; 不传=保持 token 当前组织(须为上海青浦一级网点)")
    ap.add_argument("--sender-row", default=None, help="从地址簿按关键字选寄件人(不智能填写)")
    ap.add_argument("--receiver-row", default=None, help="从地址簿按关键字选收件人(不智能填写)")
    ap.add_argument("--dest", default=None, help="自选目的网点(机构编码/名称关键字); 需存在计划路由")
    a = ap.parse_args()
    sys.exit(0 if run(a.sender, a.receiver, a.org, a.sender_row, a.receiver_row, a.dest) else 1)
