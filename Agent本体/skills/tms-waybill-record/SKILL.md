---
name: tms-waybill-record
description: 冷链TMS网点录单自动化（品控全流程公共前置）。所有品控申报（差错/问题件/工单/差重差方/仲裁）都必须先有运单——本 skill 提供录单页的完整操作知识：元素定位策略、每类控件填法、必填清单、单号抓取、常见卡点。跑任何品控流程前，先用本 skill 录一张单。当 agent 需要在鲸天系统录运单、或品控申报流程卡在录单/找不到元素/不知道怎么填表单时必须使用。
---

# 冷链 TMS 网点录单自动化（品控流程公共前置）

## 为什么必须先读这个 skill

**品控相关功能（差错/问题件/工单/差重差方/仲裁申报）测试前必须先录单**——所有申报都挂靠运单号，无运单寸步难行。录单页是全系统自动化最难啃的页面之一，裸跑（不按本 skill 的定位/填法）几乎必然卡死。以下是 2026-10 期间 30+ 次真实执行沉淀的全部操作知识。

## 录单页核心事实（先记住这 7 条）

1. **入口 URL 直达**：`http://jt-ll.test.ztoeco.com/app/#/Waybill/SiteRecord`（菜单路径：经营管理中心→云冷订单管理→网点录单；直达 URL 最稳）。页面就绪判据：`text=录运单` 出现 + 再等 6s（子应用慢加载）。子应用渲染在 iframe `#/Waybill/SiteRecord` 内，`evaluate` 必须在子帧上跑（脚本 `content(page)` 已定位子帧，找不到回退主页面）。
2. **组织必须是「上海青浦一级网点」**（或目标申报网点）：录单组织=申报组织，组织不同后续发布不了申报。
3. **页首「主单：9897xxx / 子单：9999xxx」是号段计数器，不是运单号！** 真实运单号=保存后弹窗/回填的 **12位、8开头**（如 800503235918）。子单号=运单号+4位序号（0001）。
4. **必填字段比 SOP 多一个「路由方案」**（默认路由/上海全部）——不选保存必失败，SOP 未记载。
5. **数字输入框被 Vue 拦截**：`fill()` / `type()` 无效，必须 JS value-setter + input/change 事件（见下）。
6. **下拉框点击会被外层拦截**：`click()` 报 intercepts pointer events，必须 `force=True` 或 JS click，且选项要过滤**可见的**（`.offsetParent!==null`）。
7. **保存按钮有多个同名**：取**最后一个**可见的（`btns[btns.length-1]`）。

## 字段填写速查表（已验证可直接复制）

### 寄件/收件人 —— 智能填写（推荐）
```python
def smart_fill(page, addr):
    ta = page.locator("textarea").last          # 智能填写文本域
    ta.click(); ta.fill(addr)
    page.get_by_text("识别", exact=True).last.click(timeout=8000)  # 点【识别】自动解析
    page.wait_for_timeout(2500)                  # 等回填

# 寄件(第2个"智能填写"按钮): page.get_by_text("智能填写", exact=True).nth(1).click()
# 收件(第1个):                  page.get_by_text("智能填写", exact=True).first.click()
smart_fill(page, "鲸小宝，18888888888，上海市青浦区华志路1566号")      # 寄件模板
smart_fill(page, "测试收件人，13900000002，上海市青浦区诸光路1588弄")  # 收件模板
```
格式：`姓名，手机号，地址`（中文逗号）。识别后自动带出姓名/电话/省市区。

### 物品名称 —— 普通文本框
```python
item = page.locator(".el-form-item:has-text('物品名称') input").first
item.click(); item.fill("自动化测试货物")
```

### 物品类型 / 包装类型 —— 普通 el-select 下拉
```python
for lname in ["物品类型", "包装类型"]:
    fi = page.locator(f".el-form-item:has-text('{lname}')").first
    fi.scroll_into_view_if_needed(); page.wait_for_timeout(300)
    fi.locator("input").first.click(force=True)      # 必须 force!
    page.wait_for_timeout(1200)
    page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('.el-select-dropdown__item'))
        .filter(e=>e.offsetParent!==null);           // 只点可见选项
        if(els[0])els[0].click()}""")                # 选第一个即可
    page.wait_for_timeout(500)
```

### 数字字段（实际重量/总体积/总件数/总结算重量）—— JS value-setter（关键！）
```python
for label, val in [("实际重量","3"), ("总体积","0.01"), ("总件数","1")]:
    page.evaluate("""([label, val])=>{
      const fi = Array.from(document.querySelectorAll('.el-form-item'))
        .filter(e=>e.textContent.includes(label)&&e.querySelectorAll('input').length)[0];
      if(!fi) return 'no-field';
      const inp = Array.from(fi.querySelectorAll('input')).find(i=>!i.disabled&&!i.readOnly);
      if(!inp) return 'no-input';
      inp.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      setter.call(inp, val);                                   // 原型 setter 绕过 Vue 拦截
      inp.dispatchEvent(new Event('input',{bubbles:true}));    // 必须补事件
      inp.dispatchEvent(new Event('change',{bubbles:true}));
      return 'ok';
    }""", [label, val])
```
**为什么**：这些输入框有自定义 oninput 校验/格式化，Playwright 原生输入被吞掉。返回值 `no-field/no-input` 要检查。

### 是否保价 —— 单选（选「否」即可）
```python
page.evaluate("""()=>{const bs=Array.from(document.querySelectorAll('.el-form-item'))
  .filter(e=>e.textContent.includes('是否保价'))[0];
  const rs=bs.querySelectorAll('label.el-radio');
  if(rs[1])rs[1].click()}""")   // rs[0]=是, rs[1]=否
```

### 路由方案（必填！SOP未记载）—— 区块点选
```python
page.evaluate("""()=>{const els=Array.from(document.querySelectorAll('*'))
  .filter(e=>e.childElementCount===0&&e.textContent.trim()&&e.textContent.trim().length<25
    &&e.offsetParent!==null&&e.textContent.includes('路由'));
  const lbl=els[0]; if(!lbl)return;
  let box=lbl.parentElement;
  for(let i=0;i<6&&box;i++){
    const btn=Array.from(box.querySelectorAll('button,.el-radio,.el-select__wrapper,tr,[class*=select],[class*=option]'))
      .filter(e=>e.offsetParent!==null)[0];
    if(btn){btn.click();return}   // 点第一个可选元素(默认路由)
    box=box.parentElement}}""")
```
策略：从「路由」文本向上找容器，点容器内第一个可选元素。

### 保存 + 抓单号
```python
page.evaluate("""()=>{const btns=Array.from(document.querySelectorAll('button'))
  .filter(b=>b.offsetParent!==null&&b.textContent.trim()==='保存');
  btns[btns.length-1].click()}""")     # 同名按钮取最后一个
page.wait_for_timeout(8000)
wb = page.evaluate("""()=>{const inp=document.querySelector('input[placeholder="录单保存后生成单号"]');
  return inp?inp.value:null}""")       # 占位符就是稳定锚点
# 校验: len(wb)==12 且 wb.startswith("8") 才算成功
```

## 失败排查表（卡住时按此对号入座）

| 症状 | 原因 | 解法 |
|---|---|---|
| 点击报 `intercepts pointer events`（header/p 元素拦截） | 页面浮层/表单分组容器拦截 | 全部改 JS `evaluate` 点击；或 `force=True` |
| 数字填了但保存报「请输入重量」 | 用了 `fill/type`，被 Vue 吞掉 | 用上面 JS value-setter + 双事件 |
| 下拉点开没有选项/点了没反应 | 下拉浮层在 DOM 但不可见；或点击被拦 | 选项过滤 `offsetParent!==null`；input 点击用 `force=True` |
| 保存后没有单号回填 | 路由方案没选（静默失败）或校验错误未出 | 先截图看 `.el-form-item__error` 列表；补路由方案 |
| 抓到 98977xxx/9999xxx | 抓的是页首号段计数器 | 单号只在保存后「下单成功」弹窗/单号输入框回填，placeholder=`录单保存后生成单号` |
| 页面一直「资源加载中」 | token 失效（网关403无提示） | 换 token；健康检查见 tms-arbitration-flow/01 |
| 找不到「录运单」文本 | 子应用未加载完 | `wait_for_selector("text=录运单", timeout=60000)` + 固定等 6s |
| 保存报「无可用路由」/ 目的网点搜不到 / `40001 未获取计划路由` | 寄件网点(登录机构)到目的网点没有计划路由 | 换有路由的流向，已实测流向见 `references/机构与路由实测台账.md` |
| 保价选不上 | radio 被 label 包裹 | JS 点 `label.el-radio` 本体 |

## 与其他 skill 的关系

- **本 skill 是公共前置**：差错(R-305)/问题件/工单/差重差方/仲裁(R-306) 申报前，先 `scripts/record_waybill.py` 录单。
- 仲裁全流程：录单后接 `tms-arbitration-flow`（发布0604→…→完结）。
- 业务规则出处：`tms-qa-kit/references/业务规则库.md`（R-2xx 录单字段、R-305 差错、R-306 仲裁）。
- 登录/切组织/导航公共函数：`tms-arbitration-flow/scripts/00_common.py`（本 skill 的脚本直接复用它）。

## 一键录单

```bash
cd scripts
export TMS_TOKEN=<token>          # 取法见下「token 从哪来」，不要手工找文件
python record_waybill.py            # 产出 ../current_waybill.txt + evidence/ 截图
python record_waybill.py --sender "张三，13800000001，上海市..."   # 自定义寄件人
```

### 按机构录单 + 自选目的网点（2026-12-21/23 实测能力，已并入脚本）

```bash
python record_waybill.py --org 220303 --sender-row 陆潇雷 --receiver-row 杭州测试收件 --dest 220309
```

- `--org <机构编码>`：录单前调 `POST gateway-ll/uas/auth/changeOrg/<code>` 切换登录组织（页面「寄件网点」= 登录组织，置灰不可改）；不传仍要求 `上海青浦一级网点`。账号须有该网点权限，否则脚本直接退出。
- `--sender-row / --receiver-row <关键字>`：从地址簿下拉（vxe-table）选已有记录，不传走原「智能填写」。
- `--dest <机构编码或名称关键字>`：收件卡片勾「自选」后在「目的网点」下拉选中；前提是有计划路由，否则报 40001 或搜不到。
- 已实测机构/流向/计划路由与失败样例：`references/机构与路由实测台账.md`。

## token 从哪来（用户 2026-12-10 拍板：用登录接口，禁启本地浏览器）

```bash
export TMS_TOKEN=$(python "<公司包>/skills/jingtian-token/scripts/jt_token.py" --quiet)
```

- 正解技能：**`jingtian-token`**（纯 HTTP `changeTenant` 续期，7 天滚动，零浏览器）。
- **禁止**一上来起本地 Chrome 实例去登录——必定被 SSO 拦，且浪费 1 分钟以上。
- **禁止**读散落的 `.env`/旧 token 文件——那里的 `AUTH_TOKEN` 多半早已过期，会让你误判成"token 失效"。
- 见 `jingtian-token/SKILL.md`。

> **造数要登录态时，默认方式就是按上面的 token 获取走**（用户 2026-12-11 明确）——`jt_token.py --quiet` 账密直换 + 切租户，全程零浏览器。**不需要另设降级链**：这一条就是通道本身，照它做即可。起本地 Chrome 过 SSO 是走错了路，不是需要额外预案的"意外"。

## 造数规矩（用户 2026-12-10 拍板，最高优先级）

### 1. 缺样本必须自己造，禁止扫描系统找数据

测试需要的样本（有轨迹的运单、多件运单、到付运单、有回复的问题件…）**一律现造**，不要写脚本聚合手机号/翻页扫全表去"找"。

> 反面案例（已犯）：为找"有回复的问题件"，聚合 60 个手机号查 19 张运单逐张扫，被用户当场叫停——纯浪费、不可复现、还污染环境。
> 正确做法：录一张单 → 发问题件 → 自己回一条 → 样本就有了。

### 2. 要什么字段就填什么，不要将就系统现存数据

| 测试要的样本 | 造法 |
|---|---|
| 单件运单（件数=1） | 录单时总件数填 `1` |
| 多件运单（件数>1） | 录单时总件数填 `3`、子单号 3 个 |
| 到付运单（FREIGHT） | 录单时支付方式选「到付」 |
| 有轨迹的运单 | 录完单走一次扫描/交接产生节点 |
| 吉小包-快运（盲区转中通快运） | 青浦一级网点下单，收件地址填「上海上海市浦东新区世纪大道888号」→ 命中盲区转快运链路，产出 ZTO56 运单 |
| 多回复问题件 | 同一问题件下追加第 2、3 条回复（换不同网点身份） |
| 无 FREIGHT 样本 | 按上面到付造法自己录，不要报"无样本所以阻塞" |

### 3. 造数前先看已有 skill，禁止重新探索页面

以下都已有正本，**直接复用，不要自己写脚本从 dashboard 摸索菜单**：

| 要做的事 | 用哪个 |
|---|---|
| 录单 | 本 skill `scripts/record_waybill.py` |
| 开菜单/进页面 | `chrome_jt_open_menu.js <一级栏目> <菜单名>` |
| 切租户 | `jingtian-tenant-switch` |
| 取 token | `jingtian-token` |
| 差错全流程 | `tms-error-regression` |
| 仲裁全流程 | `tms-arbitration-flow` |

用户原话："已经有录单skill，还有前后端代码库，你为什么要重新探索呢，就纯浪费时间呗"。

### 4. 造数自清

- 造之前登记名称台账 `created_names.jsonl`（运单号/问题件号/时间）。
- 跑完按台账**精确删**（`del` 指定单号）。
- **禁按前缀模糊删**——会误伤同命名格式的历史数据与他人数据。
- 产出的运单号写回 `../current_waybill.txt`，交付物里直接引用。

### 5. 通道边界

界面造数场景的报价/政策等**基础数据**，禁改由接口或 Mock 代建（细则 §十六.8）。
运单本身可以走接口（如 `checkOrder`/录单接口）造，但基础价格数据必须先由 UI 构造。
