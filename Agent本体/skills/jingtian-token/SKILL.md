---
name: jingtian-token
description: 获取鲸天测试环境（jt-ll.test.ztoeco.com）登录 token JWT，供接口调用/造数/脚本共用。当用户说"拿token/获取token/取鲸天token/token过期了/token失效/接口401/重新登录鲸天/需要一个鲸天token给脚本用"，或任何脚本/接口调用需要 Authorization 头时使用。纯 HTTP 优先（changeTenant 续期），无头浏览器仅作兜底，全程绝不启动本地 Chrome 实例、绝不占用 9333 用户实例。
---

# Skill: jingtian-token
# 鲸天 token 获取（纯 HTTP 优先 · 无头兜底 · 禁启本地浏览器）

## 铁律（用户 2026-12-10 拍板，优先级高于本文其他一切）

1. **访问测试环境默认走登录接口拿 token**，不启动本地 Chrome 实例。
2. **绝不启动用户本地浏览器**（9333 是用户交互主实例，碰它会污染全实例 localStorage，且必定被 SSO 拦）。
3. 只有用户明确说"启动本地浏览器/用我的浏览器"时才可有头；本技能所有脚本写死 `headless=True`。
4. **绝不 `taskkill /IM chrome.exe`**；`browser.close()` 只断连接不关浏览器。

## 一句话用法

```bash
python "$SKILL/scripts/jt_token.py"          # 打印 token（可直接 $(...) 取）
python "$SKILL/scripts/jt_token.py" --json   # 带元信息的状态
```

```python
from jt_token import get_token
tk = get_token()                             # str，失败抛异常
```

## token 三级来源（自动降级，不需要用户决策）

| 级 | 机制 | 联网 | 耗时 | 说明 |
|---|---|---|---|---|
| **L1 缓存** | 读 `.jt_token.txt`，校验 `expire_time` 预留 2h 余量 | 否 | ~0s | 命中即返回，日常绝大多数情况走这里 |
| **L2 续期** | `POST /uas/auth/changeTenant`，纯 HTTP 重新签发 **7 天** JWT | 是 | ~0.3s | ★主力。需一个未过期旧 token 做种子 |
| **L3 引导** | Playwright `launchPersistentContext(headless=True)` 复用已登录 profile，读 `localStorage` | 是 | ~15s | 兜底。种子彻底过期时才用，仍是无头 |

> **关键结论（2026-12-10 实测）**：`changeTenant` 会**重新签发完整 7 天有效期**的 JWT，不是只换租户。
> 因此只要每 7 天内跑过一次，token 永不过期，**全程零浏览器**。
> 实测：`expire_time 1797493477238 → 1797566945427`（+7.09 天），`code=200`。

## 接口契约（实测，正本）

| 用途 | 方法与路径 | 入参 | 出参 |
|---|---|---|---|
| 续期/切租户 | `POST http://gateway-ll.test.ztoeco.com/uas/auth/changeTenant` | `{"platformCode":"ZTOCC_PLATFORM_001","tenantId":1}` | `data.token` |
| 列租户 | `POST http://gateway-ll.test.ztoeco.com/merak/user/queryOwnershipTenant` | `{"platformCode":"ZTOCC_PLATFORM_001"}` | `data[]{tenantId,tenantCode,tenantName}` |
| 用户信息 | `POST http://gateway-ll.test.ztoeco.com/uas/user/queryDetailInfo` | `{}` | `data.currentTenantName` 等 |
| **SSO 换 token** | `POST http://gateway-ll.test.ztoeco.com/uas/auth/loginWithBox` | `{"platformCode":"ZTOCC_PLATFORM_001","code":"<SSO code>"}` | `data.token` |

**业务请求头四件（缺一即 401）**：
```
Content-Type: application/json
Authorization: <JWT>
authtoken: <JWT>
PlatformCode: ZTOCC_PLATFORM_001
client-Type: pc
```

`loginWithBox` 的 `code` 来自 SSO 回调：
```
https://sso.test.ztoeco.com/oauth2/authorize?appid=ztflTlzLmlXIGT4tbWpzO6Bw
  &redirect_uri=http://jt-ll.test.ztoeco.com/login/login.html
  &response_type=code&scope=userinfo,userprofile,user_id,usercontact&state=n1s1Am1Z1Ok
```
→ 回调 `login/login.html?code=xxx` → 前端拿 code 调 `loginWithBox` 换 token → `location.assign('?token=' + token)` 落地。
**当前状态（2026-12-10）**：SSO 已强制「中通宝盒动态密码」，静态账密通道封闭，`code` 无法自动获取 → 冷登录仍需人工扫码一次，故 L3 只在种子彻底过期时触发。

## JWT 内容

```json
{"mobile":"<账号手机号>","uid":<用户ID>,"expire_time":1797566945427}
```
有效期 **7 天**；`expire_time` 是**毫秒**时间戳。判断是否可用：`expire_time - now_ms > 2h`。

## 常见"token 过期"误判排查

| 症状 | 真因 | 处理 |
|---|---|---|
| 某脚本 401 / "Token 已过期" | 该脚本**读错了文件**（如 `ui-automation/.env` 的 `AUTH_TOKEN`，`expire_time=1793264266612` 早已过期） | 改调 `jt_token.py`，别读散落的 `.env` |
| `406 接口暂未上线` | **不是 token 问题**，是 `method` 名写错 | 见下「400 开放平台」 |
| 401 且 `days_left < 0` | 确实过期 | `--refresh`；种子也过期则 `--bootstrap` |

## 400 客服开放平台接口 ≠ 鲸天 JWT（易混淆，务必分清）

两套完全不同的鉴权：

| | 鲸天内部接口 | 400 客服开放平台 |
|---|---|---|
| 域名 | `gateway-ll.test.ztoeco.com` | `https://open-api.ztocc.com/request` |
| 鉴权 | JWT（本技能产出） | **静态 appKey + 静态 token**（不透明串，非 JWT） |
| 头 | `Authorization`/`authtoken`/`PlatformCode`/`client-Type` | `appKey`/`z-authorization`/`timestamp`/`method` |
| 有效期 | 7 天滚动 | 长期有效，冷链方提供，过期需找对方换 |

400 沙箱凭证（`D:/交付物/_tmp_pdf/call.py` 内置）：
```
APPKEY = 103655609350073087940388450000
TOKEN  = Amznaj12dhAGDG22Ba
```
**400 接口不存在"过期"问题**，报 401/403 是 appKey 权限或签名方式问题，报 406 是 method 名错。

## 400 接口 method 命名陷阱（已踩）

| 简称 | 文档写的 | **实际正确** |
|---|---|---|
| queryProblem | `com.ztocc.order.v1.customerServiceQueryProblem` ❌ | `com.ztocc.qcms.v1.customerServiceQueryProblem` ✅ |

文档 §3 接口名称表与 §6.11 消息头两处都写错（写成 `order.v1`），实测注册在 **qcms** 服务下。
用错前缀的症状就是 `{"code":"406","message":"接口暂未上线,无法调用~"}`——**这是 method 名错，不是服务未上线**。

## 造数规矩（用户 2026-12-10 拍板，与 token 同属铁律）

1. **缺样本必须自己造，禁止扫描找数据。**
   拿到一个"想知道系统里有没有一类数据"的念头时，正确动作是**造**，不是写脚本聚合手机号/翻页扫全表。
   （反面案例：为找有回复的问题件，聚合 60 个手机号扫 19 张运单，被用户当场叫停——纯浪费且不可复现。）
2. **造数前先看已有技能，禁止重新探索页面。**
   录单 → `tms-waybill-record`；差错 → `tms-error-regression`；仲裁 → `tms-arbitration-flow`；
   菜单入口 → `chrome_jt_open_menu.js`；租户 → `jingtian-tenant-switch`。
   已有 skill 覆盖的页面**一律直接复用**，自己写脚本从 dashboard 摸索菜单 = 纯浪费时间。
3. **字段想填几就填几。** 要"单件运单"就把总件数填 1；要"到付"就把支付方式选 `FREIGHT`。
   不要反过来去系统里找"恰好是单件/恰好到付"的单——那找不到也等不起。
4. **造数自清。** 造完登记名称台账（`created_names.jsonl`），跑完按台账**精确删**；
   **禁按前缀模糊删**（会误伤同命名格式的历史数据与他人数据）。
5. **造数通道边界**：界面造数场景的报价/政策等基础数据，禁改由接口或 Mock 代建（细则 §十六.8）。

## 典型调用姿势

```bash
# 脚本里取 token 调鲸天接口
TK=$(python "$SKILL/scripts/jt_token.py" --quiet)
curl -s "http://gateway-ll.test.ztoeco.com/merak/user/queryOwnershipTenant" \
  -H "Content-Type: application/json" -H "Authorization: $TK" -H "authtoken: $TK" \
  -H "PlatformCode: ZTOCC_PLATFORM_001" -H "client-Type: pc" \
  -d '{"platformCode":"ZTOCC_PLATFORM_001"}'
```

```python
from jt_token import get_token, biz_headers
tk = get_token()
req = urllib.request.Request(url, data=body, headers=biz_headers(tk), method="POST")
```

## 故障排查

| 症状 | 原因 | 处理 |
|---|---|---|
| `RESULT: failed 全部 token 来源失败` | 缓存无、种子过期、引导失败 | 看 stderr 三段日志定位；种子过期需 `--bootstrap`，若 profile 登录态也没了 → `RESULT: need-sso`，请用户中通宝盒扫码一次 |
| `RESULT: need-sso` | persistent profile 登录态失效 | 唯一需要人工的一次：用户扫码后重跑，之后 7 天内不再需要 |
| `changeTenant 失败 code=xxx` | 种子 token 已过期 / 租户 ID 不存在 | 换 `--bootstrap`；租户 ID 用 `queryOwnershipTenant` 实时取 |
| 引导 `缺 playwright` | 未安装 | `npm i playwright` 或复用 `C:/Users/Administrator/WorkBuddy/2026-10-15-14-37-38/ui-automation/node_modules/playwright`（脚本已内置兜底） |
| 取到 token 但接口仍 401 | 头没带全 / 租户不对 | 四个头缺一不可；token 是**租户域**的，跨租户要重新 `changeTenant` |

## 红线

- 绝不启有头浏览器、绝不连 9333、绝不 taskkill chrome.exe。
- token 不落日志、不进报告、不入 git（`.jt_token.txt` 已在技能目录，属运行时缓存）。
- **账密一律外置，禁写死在脚本/文档里**（2026-12-11 入 git 前清理）。取值优先级：
  1. 环境变量 `JT_LOGIN_MOBILE` + `JT_LOGIN_PASSWORD`
  2. 脚本同目录 `credentials.json`（模板=`credentials.example.json`，**已被 `.gitignore` 排除**）
  3. `agent-company.local.json` 的 `jingtian_token` 段
  三项皆无 → 脚本直接报错并打印配置指引，**不猜测不兜底**。
