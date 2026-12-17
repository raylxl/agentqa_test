---
name: tms-qa-kit
description: 冷链 TMS（鲸天系统/鲸小宝 APP）测试资产工具包。提供可测业务规则库、测试用例模板、Playwright/pytest/Locust 自动化脚手架与缺陷报告模板。当需要为该系统设计测试用例、编写 UI/接口自动化脚本、做压力测试或分析缺陷时使用。
---

# 冷链 TMS 测试资产工具包

这套工具包把冷链 TMS 的业务 SOP 转成可执行的测试资产。使用顺序固定：

1. **先查规则**：任何业务规则问题，先读 `references/业务规则库.md`。规则库没有的，说明资料未覆盖 → 列入「待确认」，禁止编造预期结果。
2. **再对齐环境**：涉及 UI 自动化、页面定位、环境登录、加载慢/弹窗问题时，必读 `references/前端架构与UI自动化适配.md`（Vue3 + Element Plus + micro-app 微前端、SSO token 注入、17s 首屏、弹窗与水印清单均已实测）。
3. **再设计方案**：按 `references/测试用例模板.md` 的六类设计方法（等价类 / 边界值 / 状态迁移 / 权限矩阵 / 时序并发 / 额度守恒）展开。
4. **最后落代码**：`references/自动化脚手架.md` 提供可直接复制运行的 Playwright + pytest + requests + Locust 骨架。
5. **缺陷输出**：按 `references/缺陷报告模板.md` 提交，必须能复现、能判定预期来源。

## 规则库使用铁律

- 每条用例的「预期结果」必须标注规则出处（文档名 + 章节）。
- 规则含时间窗口的，必须设计「临界前 / 临界点 / 临界后」三条用例。
- 规则含「机构/角色」的，必须用真实多套账号验证，禁止同账号模拟。
- 规则之间存在口径冲突时，列为冲突清单交用户裁决，不自行择一。
- 规则库中的「⚠️ 风险点」章节是已识别的疑似缺陷，设计用例时优先覆盖。

## 原始资料位置

- 本地已下载的 SOP 原文：工作区 `dingtalk-qa-docs/`（01~08 各篇 Markdown）。
- 尚未覆盖的篇章（物料购买、结算财务、相关考核、中心操作等）在钉钉文档同一空间，需要时可让用户提供链接，用 `dws doc read` 拉取后补入规则库。

## 测试环境（已实测可用）

| 项 | 值 |
|---|---|
| 主应用 | `http://jt-ll.test.ztoeco.com/dashboard`（Vue3 + Element Plus + micro-app） |
| 登录态 | `localStorage['MICRO_APP_MAIN_TOKEN_KEY'] = <JWT>`，SSO 为 `sso.test.ztoeco.com` |
| 子应用 | `https://opm-web-ll.test.ztoeco.com/`（运营管理，hash 路由）等 |
| 首屏到业务可见 | 约 17 秒（不要用 networkidle） |
| 当前登录机构 | 总部（顶部可切「预发环境 / 总部」） |

> Token 由用户提供，属于敏感凭据：**写入 `.env` 并从版本库排除**，不要在脚本、日志、用例文档中硬编码。

## 交付物清单

| 测试类型 | 交付物 | 存放位置建议 |
|---|---|---|
| 用例设计 | `cases/{模块}-测试用例.md` | 用例表 + 待确认清单 |
| UI 自动化 | `ui/tests/test_*.py`、`ui/pages/*.py`、`ui/conftest.py` | 可 `pytest` 直接跑 |
| 接口自动化 | `api/tests/test_*.py`、`api/client.py` | 同上 |
| 压测 | `perf/locustfile.py`、`perf/README.md` | 含数据准备与指标口径 |
| 缺陷 | `bugs/BUG-{序号}-{模块}.md` | 按模板 |
