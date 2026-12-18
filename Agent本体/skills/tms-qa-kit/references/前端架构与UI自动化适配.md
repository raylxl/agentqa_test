# 前端架构与 UI 自动化适配（实测环境：jt-ll.test.ztoeco.com）

> 以下均为 2026-10-26 实测结论（Playwright + headless Chromium，未登录 / 已登录各一轮），不是推测。

## 一、技术架构

| 项 | 实测结果 | 对自动化的影响 |
|---|---|---|
| 前端框架 | **Vue 3 + Element Plus**（`vue-core-*.js`、`element-plus-*.js`） | 组件结构稳定，用 Element Plus 的语义类名可定位 |
| 微前端 | **micro-app（京东）** 微前端基座，`<micro-app name="opm-web-ll">` | 子应用挂在 `<micro-app>` 内；**实测无 shadowRoot（非 shadow DOM 模式）**，选择器可直接穿透，无需特殊处理 |
| 子应用 | 独立域名部署，如 `https://opm-web-ll.test.ztoeco.com/`（标题：中通冷链-运营管理系统，hash 路由 `#/`） | 子应用可独立访问，但**直连时 body 为空**（缺少它自己的登录态），所以主流程仍应从主应用进入 |
| 构建 | Vite（`__vite__mapDeps`、`assets/js/*.js` 分包） | 刷新会重新拿 chunk，首屏耗时波动大 |
| 路由 | 主应用 `/dashboard`，子应用 hash 路由 | 不要用"URL 变了"判断跳转完成（主应用 URL 常常不变） |
| 鉴权 | SSO OAuth2：未登录会 302 到 `sso.test.ztoeco.com/oauth2/authorize?appid=...&redirect_uri=.../login/login.html`；网关 `gateway-ll.test.ztoeco.com` | 登录态注入点见下文，避免每次都走扫码登录 |
| Token 存储 | `localStorage['MICRO_APP_MAIN_TOKEN_KEY']` | 可在 `add_init_script` 里直接注入，跳过登录流程 |
| 其他依赖 | mqtt（消息推送）、jsencrypt/crypto-js（密码加密）、ztocc.umd.min.js（SDK）、zcat（埋点）、Clarity（session 录制）、AI 客服 iframe | Clarity 录制会放大页面负担；AI 客服 iframe 会遮挡右下角 |

## 二、加载性能实测（本地 headless，测试环境）

| 里程碑 | 耗时 |
|---|---|
| TTFB | 88 ms（HTML 静态文件，很快） |
| DOMContentLoaded | 1.37 s |
| load | 1.56 s |
| **业务内容可见（"待处理事项"出现）** | **约 17.5 s** |
| 进入子应用页面（点击菜单后） | ≥ 14 s 仍可能停在首页（子应用懒加载 + 数据接口慢） |

结论：
- `wait_until="networkidle"` 不可用（页面有 mqtt 长连接、埋点、Clarity 持续请求，永远不会 idle）。
- 页面文案「资源加载中...」**不能作为加载完成判据**（实测常驻 1 个节点）。
- 必须用**业务锚点元素**等待，例如 `page.wait_for_selector("text=待处理事项")`、`expect(row).to_be_visible()`。

## 三、干扰因素清单（自动化必须处理）

| 干扰 | 实测 | 处理策略 |
|---|---|---|
| 引导弹窗 | 页面上存在「引导 / 新」入口（class 含 guide），首次进入可能弹出 | 登录后统一执行 `dismiss_overlays()`：关闭引导、公告、版本提示 |
| el-overlay 遮罩 | 首页同时存在 **3 个** `.el-overlay` | 不要按数量判断；按"可见且含期望文案"判断；必要时 `page.locator('.el-overlay').first.wait_for(state='hidden')` |
| 待处理事项抽屉 | 右侧抽屉（`.el-drawer` 2 个，默认隐藏） | 点击前先判断 `is_visible()` |
| 菜单搜索浮层 | 输入框聚焦/点击会弹出搜索面板（含"运单管理"等重复文案） | **禁止用 `get_by_text("运单管理").first`**（会命中浮层）→ 用侧边栏容器内定位 |
| AI 客服 iframe | `aitalk.houpe.top/widget`、`10.7.76.161:3000` 两个 iframe 常驻右下角 | 定位时排除 iframe：`page.locator("micro-app …")` 而非全局 text；必要时注入 CSS 隐藏 |
| 页面水印 | 全屏水印（含账号名 + 日期，canvas/伪元素渲染） | 不影响 DOM 定位，但**截图对比/视觉回归会全部失败**，需屏蔽水印层或用忽略区域 |
| 顶部"更多"、租户/机构切换 | 顶部有「更多租户」「冷链快运」「预发环境 / 总部」切换 | 测试开始前断言当前机构与租户，避免在错误机构下执行权限用例 |
| 弹窗并发 | 多个 drawer/overlay 叠层 | 每次操作前做一次"浮层状态快照"，操作后校验目标浮层唯一 |

## 四、推荐的登录与初始化方案（已验证可行）

```python
TOKEN = os.getenv("TMS_TOKEN")          # 从 SSO 提取的 JWT，勿写入仓库
BASE  = os.getenv("BASE_URL")           # http://jt-ll.test.ztoeco.com

ctx = browser.new_context(viewport={"width": 1680, "height": 950})
ctx.add_init_script(f"try{{localStorage.setItem('MICRO_APP_MAIN_TOKEN_KEY','{TOKEN}')}}catch(e){{}}")
page = ctx.new_page()
page.goto(f"{BASE}/dashboard", wait_until="domcontentloaded", timeout=90_000)
page.wait_for_selector("text=待处理事项", timeout=60_000)   # 业务锚点，不要用 networkidle
_dismiss_overlays(page)
```

已验证：注入该 token 后 `queryDetailInfo`、`queryOrgList`、`permission/queryButtonList` 等接口返回 200，页面正常渲染，机构显示「总部」。

**注意**：token 内有 `expire_time`（JWT payload），过期后会 302 回 SSO。脚本要在 `conftest` 里做一次 token 有效性预检（打开 `/dashboard` 后断言未被重定向到 `sso.`），失效则 fail fast 并提示重新取 token。

## 五、稳健的页面操作模式

```python
def dismiss_overlays(page):
    """登录后与每次路由跳转后调用：关闭引导/公告/版本提示，不误关业务弹窗。"""
    for text in ("我知道了", "知道了", "跳过", "关闭", "不再提示"):
        btn = page.get_by_role("button", name=text)
        if btn.count() and btn.first.is_visible():
            btn.first.click()
    guide_close = page.locator("[class*=guide] [class*=close]")
    if guide_close.count() and guide_close.first.is_visible():
        guide_close.first.click()

def gotosidebar_item(page, text):
    """侧边栏定位，避开菜单搜索浮层与顶部同名入口。"""
    menu = page.locator(".el-menu").first          # 侧边栏根
    menu.get_by_text(text, exact=True).first.click()
```

**等待三级策略**（按优先级）：
1. 业务锚点：`expect(page.get_by_text("待处理事项")).to_be_visible()`
2. 列表就绪：`expect(page.locator("tbody tr").first).to_be_visible()` 或空态文案「暂无数据」
3. 兜底：`page.wait_for_load_state("load")` + 显式 `expect(...)`，**允许单点 `timeout=30_000`，禁止 sleep**

## 六、测试数据现状（可直接借用）

首页指标实测（2026-10-26 12:46，总部机构）：

| 指标 | 值 |
|---|---|
| 待接单 | 4717 |
| 待交货 | 1569 |
| 待提货 | 8 |
| 待签收 | 0 |
| 改单确认待处理 | 23 |
| 品控待处理 | 2707 |
| 回单待登记 | 1179 |

含义：测试环境**有充足的存量数据**可用于列表查询、筛选、分页类用例；但**写操作仍需自造数据**并用独立单号段（如 `QAT26xxxx`），避免污染业务报表。

## 七、主菜单结构（实测顶层，31+ 项）

首页、PDA操作管理、OMS订单中心、基础管理、仓链重构、工作台、经营管理中心、冷链财务管理、数据预警、中通冷链业务员APP（鲸小宝）、系统管理、仓储中心、服务质量、服务质量平台、运营运输管理、运营操作管理、网络货运、基础资料、货运财务管理、业务基础数据、货源管理、IT管理中心、数据监控、仓链报表、仓链账单管理、仓链报价管理、智能办公、测试二级目录2、测试007 …

映射提示：SOP 里的「运单管理」在 **运营操作管理** 下；「品控工作台 / 工单 / 问题件 / 仲裁」在 **服务质量** 下；「商户电子面单账户管理」在 **经营管理中心** 下。

## 八、待确认（需向研发/环境管理员索取）

1. 子应用清单与各自域名（目前只探到 `opm-web-ll`，其他子应用域名未知）。
2. 是否有可用的**接口鉴权方式**（token 直传 header 还是需要签名）—— 决定接口自动化能否落地。
3. 测试环境是否有**可控时钟 / 时间旅行**能力（72h、48h、120h 类规则强依赖）。
4. 环境是否长期稳定可用（本次实测可用，但存在 `10.7.76.161:3000`、`ERR_NAME_NOT_RESOLVED` 等异常请求，说明部分依赖不通）。
5. 弹窗是否有"一次性标记"（关掉后下次不再弹），这决定 `dismiss_overlays` 是幂等还是必经步骤。
