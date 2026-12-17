# -*- coding: utf-8 -*-
"""
TMS仲裁全流程 公共库
所有分步脚本 import 本文件。运行前: export TMS_TOKEN=<token>
"""
import os, json, time, re
from playwright.sync_api import sync_playwright

DASHBOARD = "http://jt-ll.test.ztoeco.com/dashboard"
TOKEN = os.environ.get("TMS_TOKEN", "")
WB_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "current_waybill.txt")
EVID = os.path.join(os.path.dirname(os.path.abspath(__file__)), "evidence")

# 业务常量(与测试环境组织对齐)
ORG_DECLARE = "上海青浦一级网点"   # 申报网点(录单/发布/理赔申诉)
ORG_DUTY    = "上海分拨中心"        # 责任网点(仲裁申诉)
ORG_HQ      = "总部"               # 分配/处理/审核/申诉处理/申诉审核
HANDLER     = "牛贺"               # 分配管理处理人

def read_waybill():
    if os.path.exists(WB_FILE):
        return open(WB_FILE).read().strip()
    return ""

def write_waybill(wb):
    open(WB_FILE, "w").write(wb)

def shot(page, name):
    os.makedirs(EVID, exist_ok=True)
    page.screenshot(path=os.path.join(EVID, name))

def launch():
    """启动浏览器+登录, 返回 (p, browser, page)

    用系统已安装的 Chrome（channel='chrome'）+ headless，
    避免 playwright 自带 chromium 未下载导致的 'Executable doesn't exist'。
    仍是无头，不启动用户本地浏览器实例。
    """
    if not TOKEN:
        raise SystemExit("!! 未设置 TMS_TOKEN 环境变量")
    p = sync_playwright().start()
    b = _launch_browser(p)
    ctx = b.new_context(viewport={"width": 1680, "height": 950})
    ctx.add_init_script(f"try{{localStorage.setItem('MICRO_APP_MAIN_TOKEN_KEY','{TOKEN}')}}catch(e){{}}")
    page = ctx.new_page()
    return p, b, page


# 防 https 自动升级（鲸天全程 http，出现 https 即异常）
_CHROME_ARGS = [
    "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForEngagedSites",
]


def _launch_browser(p):
    """优先系统 Chrome(headless)；无则回退 playwright 自带 chromium(headless)。"""
    try:
        return p.chromium.launch(headless=True, channel="chrome", args=_CHROME_ARGS)
    except Exception as e:  # noqa: BLE001
        print("[launch] 系统 Chrome 启动失败(%s)，回退 playwright chromium" % str(e)[:120])
        return p.chromium.launch(headless=True, args=_CHROME_ARGS)

def login(page):
    """打开dashboard并等主框架就绪. 判据用 .drop-name(组织名), 勿用'待处理事项'文本(会被'资源加载中'遮挡)"""
    page.goto(DASHBOARD, wait_until="domcontentloaded", timeout=90000)
    page.wait_for_selector(".drop-name", timeout=90000)
    page.wait_for_timeout(8000)
    page.keyboard.press("Escape"); page.wait_for_timeout(600)
    kill_message_boxes(page)
    org = get_org(page)
    print("[登录] 当前组织:", org)
    return org

def get_org(page):
    return page.evaluate("()=>{const els=document.querySelectorAll('.drop-name'); return els[1]?els[1].textContent.trim():''}")

def kill_message_boxes(page):
    """循环点掉所有 el-overlay.is-message-box"""
    page.evaluate("""()=>{for(let i=0;i<5;i++){const mb=document.querySelector('.el-overlay.is-message-box'); if(!mb)break; const b=Array.from(mb.querySelectorAll('button')).find(b=>b.getBoundingClientRect().width>0); if(b)b.click();}}""")
    page.wait_for_timeout(400)

def switch_org(page, name):
    """切组织. 切换器=第2个.drop-name(第1个是'更多租户'), 切完界面刷新~15s"""
    org = get_org(page)
    if name in org:
        print(f"[组织] 已在 {org}")
        return True
    print(f"[组织] {org} -> {name}")
    page.locator(".drop-name").nth(1).click(timeout=10000); page.wait_for_timeout(2000)
    page.evaluate("""(n)=>{const menus=Array.from(document.querySelectorAll('.el-dropdown-menu,.el-popper')).filter(e=>e.getBoundingClientRect().width>0); const items=Array.from(menus[menus.length-1].querySelectorAll('li')); const h=items.find(e=>e.textContent.trim().includes(n)); if(h)h.click()}""", name)
    page.wait_for_timeout(2500)
    # 切换确认弹窗
    page.evaluate("""()=>{const mbs=Array.from(document.querySelectorAll('.el-overlay-message-box,.el-message-box')).filter(m=>m.getBoundingClientRect().width>0); if(mbs.length){const b=Array.from(mbs[0].querySelectorAll('button')).find(b=>/确认|确定/.test(b.textContent)); if(b)b.click()}}""")
    page.wait_for_timeout(15000)
    org2 = get_org(page)
    print(f"[组织] 切换后: {org2}")
    page.keyboard.press("Escape"); page.wait_for_timeout(400)
    kill_message_boxes(page)
    return name in org2

def open_arbitration(page):
    """导航: 服务质量平台 -> 品控工作台(操作) -> 仲裁tab. JS click 绕过 header 拦截"""
    # 关引导浮层
    page.evaluate("""()=>{const guides=Array.from(document.querySelectorAll('.el-overlay, .guide-step, [class*=guide], .el-drawer')).filter(g=>g.getBoundingClientRect().width>0&&g.getBoundingClientRect().height>0); guides.forEach(g=>{const btn=Array.from(g.querySelectorAll('button')).find(b=>/跳过|知道了|关闭/.test(b.textContent)); if(btn)btn.click()});}""")
    page.wait_for_timeout(800)
    page.locator(".menu-item-title").filter(has_text="服务质量平台").first.click(timeout=15000)
    # 等子菜单出现'品控工作台(操作)'叶子
    for _ in range(20):
        page.wait_for_timeout(2000)
        cand = page.locator(".menu-item-title, .el-menu-item, .el-tree-node__label, a, span").filter(has_text="品控工作台")
        ok = False
        for j in range(cand.count()):
            el = cand.nth(j)
            try:
                if el.is_visible() and "操作" in el.inner_text():
                    ok = True; break
            except Exception:
                continue
        if ok:
            break
    page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('.el-tree-node__label, .el-menu-item, span, a')).filter(e=>e.getBoundingClientRect().width>0 && e.textContent.trim().includes('品控工作台') && e.textContent.trim().includes('操作')); if(els.length)els[els.length-1].click()}""")
    page.wait_for_timeout(3000)
    page.wait_for_selector("text=工单中心", timeout=60000); page.wait_for_timeout(4000)
    page.get_by_text("仲裁", exact=True).first.click(timeout=15000)
    page.wait_for_selector("text=已完结", timeout=30000); page.wait_for_timeout(5000)
    kill_message_boxes(page)
    page.wait_for_timeout(800)

def click_subtab(page, keyword):
    """点子页签(带计数如'待处理(1)'), 多个同名取可见的那个"""
    t = page.get_by_text(keyword, exact=False)
    for ti in range(t.count()):
        t_el = t.nth(ti)
        try:
            if t_el.is_visible():
                t_el.click(timeout=8000); page.wait_for_timeout(5000); return True
        except Exception:
            continue
    return False

def find_row(page, waybill, tabs=("待处理(", "处理中(", "全部")):
    """在各子页签中找目标行"""
    for kw in tabs:
        click_subtab(page, kw)
        row = page.locator("tbody tr").filter(has_text=waybill).first
        if row.count():
            return row
    return page.locator("tbody tr").filter(has_text=waybill).first

def row_buttons(page, waybill):
    return page.locator("tbody tr").filter(has_text=waybill).first.evaluate(
        "r=>Array.from(r.querySelectorAll('button')).filter(e=>e.getBoundingClientRect().width>0).map(e=>e.textContent.trim())")

def click_row_btn(page, waybill, name):
    """点行内指定按钮"""
    return page.evaluate(f"""()=>{{const rows=Array.from(document.querySelectorAll('tbody tr')).filter(r=>r.textContent.includes('{waybill}')); if(!rows.length)return 'no-row'; const btn=Array.from(rows[0].querySelectorAll('button')).find(b=>b.textContent.trim()==='{name}'); if(!btn)return 'no-btn'; btn.click(); return 'clicked'}}""")

def row_status(page, waybill):
    """取行文本(含双线状态)"""
    row = page.locator("tbody tr").filter(has_text=waybill).first
    if row.count():
        return row.evaluate("r=>r.innerText.replace(/\\n/g,' | ')")
    body = page.locator("body").inner_text()
    i = body.find(waybill)
    return body[max(0, i-40):i+300].replace("\n", " | ") if i >= 0 else "NOT-FOUND"

def pick_cascade(page):
    """el-cascader-panel 三级级联: 逐级点每级menu的第一个node, 最多3级"""
    picked = []
    for level in range(3):
        r = page.evaluate("""()=>{
          const panels = Array.from(document.querySelectorAll('.el-cascader-panel')).filter(p=>p.getBoundingClientRect().width>0);
          if(!panels.length) return 'no-panel';
          const menus = panels[0].querySelectorAll('.el-cascader-menu');
          const m = menus[menus.length-1];
          if(!m) return 'no-menu';
          const opts = Array.from(m.querySelectorAll('.el-cascader-node')).filter(o=>o.getBoundingClientRect().width>0);
          if(!opts.length) return 'no-opts';
          opts[0].click();
          return 'picked:'+opts[0].innerText.trim().slice(0,20);
        }""")
        picked.append(r)
        if r.startswith('no-'):
            break
        page.wait_for_timeout(1200)
    return picked

def close_cascade(page):
    """关级联面板: 点dialog标题区(勿按Escape会关整个弹窗)"""
    page.evaluate("""()=>{
      const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0);
      if(dlgs.length){const t=dlgs[0].querySelector('.el-dialog__title, [class*=title]'); if(t){t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); t.click();}}
    }""")
    page.wait_for_timeout(800)

def set_input_value(page, label, val, scope_dialog=True):
    """JS value-setter + input/change 事件绕过 Vue 拦截"""
    return page.evaluate("""([label, val, sd])=>{
      const cands = sd ? Array.from(document.querySelectorAll('.el-dialog, [role=dialog], .el-drawer')).filter(d=>d.getBoundingClientRect().width>0) : [document];
      const root = cands.length ? cands[cands.length-1] : document;
      const fi = Array.from(root.querySelectorAll('.el-form-item')).filter(e=>e.textContent.includes(label)&&e.querySelectorAll('input').length)[0];
      if(!fi) return 'no-item';
      const inp = Array.from(fi.querySelectorAll('input')).find(i=>!i.disabled&&!i.readOnly);
      if(!inp) return 'no-input';
      inp.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      setter.call(inp, val);
      inp.dispatchEvent(new Event('input',{bubbles:true}));
      inp.dispatchEvent(new Event('change',{bubbles:true}));
      return 'ok';
    }""", [label, val, scope_dialog])

def fill_fee_and_pass(page, tag, amount="10"):
    """处理/申诉处理tab内: 有责+每行三级级联+金额+意见+处理通过. 静默拦截时级联未选完整"""
    # 有责
    page.evaluate("""()=>{
      const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
      const radios = Array.from(d.querySelectorAll('label.el-radio')).filter(r=>r.getBoundingClientRect().width>0);
      const you = radios.find(r=>r.textContent.trim()==='有责');
      if(you) you.click();
    }""")
    page.wait_for_timeout(800)
    # 费用行数
    rows_n = page.evaluate("""()=>{
      const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
      const r0 = d.querySelector('.el-table__row, tbody tr');
      return r0 ? r0.parentElement.querySelectorAll('tr').length : 0;
    }""")
    print(f"[{tag}] 费用行数: {rows_n}")
    for ri in range(rows_n):
        # 点该行责任类型input(td2)触发级联
        page.evaluate("""(ri)=>{
          const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
          const r0 = d.querySelector('.el-table__row, tbody tr');
          const rows = r0.parentElement.querySelectorAll('tr');
          const tds = rows[ri].querySelectorAll('td');
          const inp = tds[2] ? tds[2].querySelector('input') : null;
          if(inp){ inp.focus(); inp.click(); }
        }""", ri)
        page.wait_for_timeout(1800)
        picked = pick_cascade(page)
        print(f"[{tag}] r{ri} 级联: {picked}")
        close_cascade(page)
        # 金额(td6)
        page.evaluate("""([ri, amount])=>{
          const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
          const r0 = d.querySelector('.el-table__row, tbody tr');
          const rows = r0.parentElement.querySelectorAll('tr');
          const tds = rows[ri].querySelectorAll('td');
          const inp = tds[6] ? tds[6].querySelector('input') : null;
          if(inp){
            inp.focus();
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
            setter.call(inp, amount);
            inp.dispatchEvent(new Event('input',{bubbles:true}));
            inp.dispatchEvent(new Event('change',{bubbles:true}));
          }
        }""", [ri, amount])
        page.wait_for_timeout(500)
    # 处理意见(第一个可见textarea)
    page.evaluate("""()=>{
      const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
      const tas = Array.from(d.querySelectorAll('textarea')).filter(t=>t.getBoundingClientRect().width>0);
      if(tas.length) tas[0].focus();
    }""")
    page.keyboard.type(f"总部{tag}：责任成立，责任类型已选定，费用核定无误（自动化测试）", delay=25)
    page.wait_for_timeout(800)
    shot(page, f"step_{tag}_filled.png")
    # 处理通过
    reqs = []
    def on_resp(r):
        if r.request.method == "POST" and "qcms" in r.url:
            reqs.append((r.url.split('/')[-1], r.status))
    page.on("response", on_resp)
    clicked = page.evaluate("""()=>{
      const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0)[0];
      const btn = Array.from(d.querySelectorAll('button')).find(b=>b.textContent.trim()==='处理通过' && b.getBoundingClientRect().width>0);
      if(btn){btn.click(); return 'clicked'}
      return 'no-btn';
    }""")
    page.wait_for_timeout(6000)
    # 确认弹窗
    page.evaluate("""()=>{const mbs=Array.from(document.querySelectorAll('.el-overlay-message-box,.el-message-box')).filter(m=>m.getBoundingClientRect().width>0); if(mbs.length){const b=Array.from(mbs[0].querySelectorAll('button')).find(b=>/确定|确认/.test(b.textContent)); if(b)b.click()}}""")
    page.wait_for_timeout(6000)
    page.remove_listener("response", on_resp)
    print(f"[{tag}] POST: {reqs[-4:]}")
    shot(page, f"step_{tag}_result.png")
    api_ok = any(x[0] in ("handlePass", "appealHandle") and x[1] == 200 for x in reqs)
    return clicked == 'clicked' and api_ok

def submit_audit(page, tag):
    """审核/申诉审核: 点行内审核->填意见->审核通过"""
    reqs = []
    def on_resp(r):
        if r.request.method == "POST" and "qcms" in r.url:
            reqs.append((r.url.split('/')[-1], r.status))
    page.on("response", on_resp)
    page.evaluate("""()=>{
      const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0);
      const dd = d[d.length-1];
      const tas = Array.from(dd.querySelectorAll('textarea')).filter(t=>t.getBoundingClientRect().width>0);
      if(tas.length) tas[0].focus();
    }""")
    page.keyboard.type(f"总部{tag}：复核完毕，责任与费用核定无误（自动化测试）", delay=25)
    page.wait_for_timeout(600)
    clicked = page.evaluate("""()=>{
      const d = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(x=>x.getBoundingClientRect().width>0);
      const dd = d[d.length-1];
      const btn = Array.from(dd.querySelectorAll('button')).find(b=>b.textContent.trim()==='审核通过' && b.getBoundingClientRect().width>0);
      if(btn){btn.click(); return 'clicked'}
      return 'no-btn';
    }""")
    page.wait_for_timeout(6000)
    page.evaluate("""()=>{const mbs=Array.from(document.querySelectorAll('.el-overlay-message-box,.el-message-box')).filter(m=>m.getBoundingClientRect().width>0); if(mbs.length){const b=Array.from(mbs[0].querySelectorAll('button')).find(b=>/确定|确认/.test(b.textContent)); if(b)b.click()}}""")
    page.wait_for_timeout(6000)
    page.remove_listener("response", on_resp)
    print(f"[{tag}] POST: {reqs[-4:]}")
    shot(page, f"step_{tag}_result.png")
    api_ok = any(x[0] in ("audit", "appealAudit") and x[1] == 200 for x in reqs)
    return clicked == 'clicked' and api_ok

def submit_appeal(page, tag):
    """网点申诉: 填申诉内容->申诉完成"""
    reqs = []
    def on_resp(r):
        if r.request.method == "POST" and "qcms" in r.url:
            reqs.append((r.url.split('/')[-1], r.status))
    page.on("response", on_resp)
    page.evaluate("""()=>{
      const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(d=>d.getBoundingClientRect().width>0);
      const d = dlgs[dlgs.length-1];
      const tas = Array.from(d.querySelectorAll('textarea')).filter(t=>t.getBoundingClientRect().width>0);
      if(tas.length) tas[0].focus();
    }""")
    page.keyboard.type(f"{tag}：对处理结果有异议，申请复核责任判定与费用核定（自动化测试）", delay=25)
    page.wait_for_timeout(800)
    shot(page, f"step_{tag}_filled.png")
    clicked = page.evaluate("""()=>{
      const dlgs = Array.from(document.querySelectorAll('.el-dialog, [role=dialog]')).filter(d=>d.getBoundingClientRect().width>0);
      const d = dlgs[dlgs.length-1];
      const btn = Array.from(d.querySelectorAll('button')).find(b=>b.textContent.trim()==='申诉完成' && b.getBoundingClientRect().width>0);
      if(btn){btn.click(); return 'clicked'}
      return 'no-btn';
    }""")
    page.wait_for_timeout(6000)
    page.evaluate("""()=>{const mbs=Array.from(document.querySelectorAll('.el-overlay-message-box,.el-message-box')).filter(m=>m.getBoundingClientRect().width>0); if(mbs.length){const b=Array.from(mbs[0].querySelectorAll('button')).find(b=>/确定|确认/.test(b.textContent)); if(b)b.click()}}""")
    page.wait_for_timeout(6000)
    page.remove_listener("response", on_resp)
    print(f"[{tag}] POST: {reqs[-4:]}")
    shot(page, f"step_{tag}_result.png")
    api_ok = any(x[0] == "appeal" and x[1] == 200 for x in reqs)
    return clicked == 'clicked' and api_ok

def check_token_alive():
    """token 预检: 必须看响应体(失效token也回HTTP200, body里code=408)"""
    import urllib.request
    if not TOKEN:
        return False, "未设置TMS_TOKEN"
    req = urllib.request.Request(
        "http://gateway-ll.test.ztoeco.com/qcms-gw-eco/api/qcms/arbitrationClaimsManage/findByPage",
        data=json.dumps({"pageNum":1,"pageSize":1}).encode(),
        headers={"Content-Type":"application/json","token":TOKEN,"Authorization":TOKEN},
        method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode())
            if body.get("code") == "200":
                return True, "token有效"
            return False, f"token失效: code={body.get('code')} {body.get('message')}"
    except Exception as e:
        return False, f"请求异常: {e}"
