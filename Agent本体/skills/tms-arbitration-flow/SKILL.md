---
name: tms-arbitration-flow
description: 冷链TMS仲裁全流程自动化测试套件（录单→发布0604→协商→升级总部→分配→双线处理→双线审核→双线申诉→申诉处理→申诉审核→完结，14节点）。提供可复用 Playwright 公共库 + 分步脚本 + 一键全流程入口。当需要在鲸天系统真实执行/回归仲裁业务全链路时使用。
---

# 冷链 TMS 仲裁全流程自动化 Skill

把已实证跑通的 0604（含理赔）仲裁 14 节点全流程，封装成可复用、可断言、可持续回归的自动化套件。

## 一、前置条件（缺一不可，先逐项确认）

| 项 | 说明 | 获取方式 |
|---|---|---|
| 有效 token | 环境变量 `TMS_TOKEN`（服务端有效期远短于 JWT 声明的 expire_time，**过夜基本失效**，失效症状见下） | 用户提供（浏览器 F12 → localStorage['MICRO_APP_MAIN_TOKEN_KEY']） |
| 起始组织 | 必须是**上海青浦一级网点CS1**（录单+发布仲裁都要求组织一致） | 登录后默认或切换 |
| Python 环境 | `playwright` 已安装 + `playwright install chromium --only-shell` 已执行 | pip 安装 |
| 录单地址簿 | 寄件/收件智能填写文本（默认用测试地址） | 可配 |

**token 失效的两种症状**（先跑 `01_health_check.py` 确认，不要盲目重跑）：
1. 浏览器控制台 `gateway-ll.../uas/user/queryDetailInfo` 返回 **403**，页面永远停在「资源加载中」——不要重试，直接找用户要新 token。
2. curl POST 返回 HTTP 200 但响应体 `{"code":"408","message":"无效令牌,禁止访问~"}` —— 同上，需换 token。**注意：必须看响应体，不能只看状态码。**

## 二、目录结构与执行顺序

```
scripts/
├── 00_common.py            # 公共库（登录/切组织/导航/级联/费用表/断言）被所有脚本 import
├── 01_health_check.py      # 前置检查：token有效性+目标单状态
├── 10_record.py            # 步骤1 录单（智能填写+路由方案+抓单号）
├── 20_publish.py           # 步骤2 发布0604仲裁（运单号带出+责任网点+子单+金额+发布）
├── 30_negotiate_escalate.py# 步骤3 协商+升级总部（网点视角）
├── 40_assign.py            # 步骤4 总部分配（切总部→分配管理→勾选→分配→处理人牛贺）
├── 50_handle_arb.py        # 步骤5 总部处理-仲裁线（有责+三级级联+金额+意见+处理通过）
├── 51_audit_arb.py         # 歌骤6 总部审核-仲裁线（意见+审核通过）
├── 60_handle_claim.py      # 步骤7 总部处理-理赔线（切理赔处理tab，同构表单）
├── 61_audit_claim.py       # 步骤8 总部审核-理赔线
├── 70_appeal_arb.py        # 步骤9 仲裁申诉（切上海分拨中心/责任网点视角）
├── 71_appeal_claim.py      # 步骤10 理赔申诉（切青浦CS/申报网点视角）
├── 80_appeal_handle.py     # 步骤11 总部申诉处理×2（仲裁申诉处理tab→理赔申诉处理tab）
├── 81_appeal_audit.py      # 步骤12 总部申诉审核×2（先仲裁后理赔，断言依赖关系）
├── 90_verify_final.py      # 步骤13 终态校验（已完结/已完结 + 证据截图）
└── run_full_flow.py        # 一键全流程（顺序调度+单号传递+失败中断+汇总报告）
```

## 三、执行方式

### 方式A：一键全流程（推荐）
```bash
cd scripts
export TMS_TOKEN=<token>            # Windows: set TMS_TOKEN=...
python run_full_flow.py             # 全自动14节点，单号通过 current_waybill.txt 传递
python run_full_flow.py --wb 800503235918   # 从指定单号续跑（跳过录单）
```

### 方式B：分步执行（调试/断点续跑）
```bash
export TMS_TOKEN=<token>
python 10_record.py                 # 产出 current_waybill.txt
python 20_publish.py                # 读 current_waybill.txt
python 30_negotiate_escalate.py     # ...
python 40_assign.py
python 50_handle_arb.py && python 51_audit_arb.py
python 60_handle_claim.py && python 61_audit_claim.py
python 70_appeal_arb.py && python 71_appeal_claim.py
python 80_appeal_handle.py && python 81_appeal_audit.py
python 90_verify_final.py
```

### 方式C：pytest 集成（可选）
```bash
pytest test_full_flow.py -v --tb=short
```

## 四、每步的核心操作与断言（规则出处：业务规则库 R-306 v5.1）

| 步 | 视角(组织) | 核心操作 | 关键选择器/技术 | 接口断言 | 状态断言 |
|---|---|---|---|---|---|
| 1 录单 | 青浦CS | 智能填写寄件/收件、物品信息、路由方案（**必填**）、保存后抓 12位8开头单号 | `input[placeholder="录单保存后生成单号"]`；数字输入用 JS value-setter + input/change 事件 | — | 下单成功弹窗 |
| 2 发布 | 青浦CS | 服务质量平台→品控工作台(操作)→仲裁→【发布】→滚到0604→hover→【去申报】→我已知晓→填表（运单号带出申报网点/子单、责任网点300002、物品类型、价值100/索赔50）→发布 | 责任网点=vxe-pulldown 表格下拉（搜"300002"）；责任类型三级级联见步骤5 | 发布成功无校验错误 | 列表新增行=待协商/待协商 |
| 3 协商升级 | 青浦CS | 行【协商】→面板【升级总部】 | 升级后生成 ZC 编号 | — | 待协商→待处理 |
| 4 分配 | **总部** | 仲裁→分配管理→待分配→勾选→【分配】→处理人=牛贺 | 组织切换=第2个`.drop-name`（第1个是“更多租户”） | — | 已分配列表见行 |
| 5 处理仲裁线 | 总部 | 待处理→行【处理】→仲裁处理tab：有责+费用表每行选责任类型三级级联+金额→意见→处理通过 | **级联不选完整“处理通过”静默拦截**（无提示无请求）；级联面板关闭点dialog标题区勿按Esc | `handlePass` 200 | 仲裁线→待审核 |
| 6 审核仲裁线 | 总部 | 行【审核】→仲裁审核tab：意见→审核通过 | 一次只审一条线 | `audit` 200 | 仲裁线→待申诉 |
| 7 处理理赔线 | 总部 | 行【处理】→切「理赔处理」tab，表单同构 | 双tab真tab，分开处理 | `handlePass` 200 | 理赔线→待审核 |
| 8 审核理赔线 | 总部 | 行【审核】→理赔审核tab：意见→审核通过 | | `audit` 200 | 双线=待申诉/待申诉 |
| 9 仲裁申诉 | **上海分拨中心** | 待处理→行【申诉】→「仲裁申诉」tab自动激活→申诉内容→申诉完成 | 申诉弹窗按组织角色自动定位tab | `appeal` 200 | 仲裁线→待申诉处理 |
| 10 理赔申诉 | **青浦CS** | 同上，打开自动到「理赔申诉」tab | | `appeal` 200 | 理赔线→待申诉处理 |
| 11 申诉处理 | 总部 | 行【处理】→「仲裁申诉处理」tab（费用表同构必填）→处理通过；重开→「理赔申诉处理」tab→处理通过 | 同步骤5静默拦截坑 | `appealHandle` 200 ×2 | 双线→待申诉审核 |
| 12 申诉审核 | 总部 | 行【审核】→**只有「仲裁申诉审核」tab（无理赔申诉审核，强依赖已实证）**→审核通过；重开→「理赔申诉审核」tab→审核通过 | 仲裁申诉审核前理赔无入口=业务规则，非缺陷 | `appealAudit` 200 ×2 | 仲裁线先已完结→双线已完结 |
| 13 终态 | 总部 | 全部列表查行 | | — | **已完结/已完结** |

## 五、公共库 00_common.py 关键函数（所有步骤复用）

```python
login(page)                     # token注入+打开dashboard+wait .drop-name(勿用文本判据)
switch_org(page, name)          # 第2个.drop-name→下拉li→确认弹窗→15s刷新
open_arbitration(page)          # 服务质量平台→品控工作台(操作)→仲裁tab；JS click绕header拦截
click_subtab(page, "待处理(")    # 带计数的子页签，多个匹配取可见
find_row(page, waybill)         # tbody tr 过滤运单号
fill_fee_and_pass(page, tab)    # 有责+每行三级级联+金额+意见+处理通过（申诉处理/处理通用）
pick_cascade(page)              # el-cascader-panel 逐级点第一个node×3；关面板点标题
set_input_value(page, label, v) # JS value-setter + input/change 事件（绕Vue拦截）
kill_message_boxes(page)        # 循环点掉 el-overlay.is-message-box
wait_api(page, "handlePass")    # 监听 qcms POST 断言 200
```

## 六、断言与证据

- 每步成功后 `evidence/` 截图（`evidence/step{N}_{名称}.png`）
- 关键状态断言用行内文本：`已完结`/`待申诉`/`待审核` 等在 `tbody tr` 中断言
- run_full_flow.py 汇总各步耗时/结果/接口状态码，输出 `evidence/full_flow_report.md`
- **12 步依赖断言（核心）**：仲裁申诉审核弹窗 tabs 中必须不存在「理赔申诉审核」→ 若存在即为**规则失效缺陷**

## 七、已知风险与回退

| 风险 | 症状 | 处置 |
|---|---|---|
| token 中途失效 | 403/408、页面「资源加载中」 | 01_health_check 预检+各步前置软检查；失效即停，向用户要新 token 后 `--wb` 续跑 |
| 处理通过静默拦截 | 点按钮无请求无提示 | 检查费用表责任类型三级级联是否每行选完整（r0/r1 各3级） |
| 单据24H未修改被取消 | 行消失 findByPage total=0 | 重跑 10_record.py 从头开始 |
| 页面加载慢 | 首屏~17s，networkidle 永不触发 | 全部用 domcontentloaded+固定 wait，判据用 `.drop-name` |
| guide浮层/header拦截点击 | Playwright 报 intercepts pointer events | open_arbitration 里已内置 JS click 绕过 |

## 八、规则库联动

本 skill 的全部预期结果出处：`tms-qa-kit/references/业务规则库.md` **R-306 v5.1**（状态机、申诉组织分工、审核依赖、时间窗口 48H/24H/120H）。业务口径问题先查规则库，不要编造预期。
