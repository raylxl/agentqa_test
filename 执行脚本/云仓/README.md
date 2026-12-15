# 云仓（WMS）执行脚本

> 建目录：2026-12-15（用户指定）

## 放什么

WMS / 云仓相关的一切执行脚本，按业务目录归口：

- 主流程用例执行脚本（TOB 出库、TOC 交易出库）
- 配货模式、波次、波次规则相关脚本
- 库侧核对、导出比对、样本过滤等辅助脚本
- 逐条用例的校验脚本（`tcXXX-*.js`、`*-checks.js` 等）

## 与 `执行脚本/wms-manifest/` 的关系

`wms-manifest/` 是**当前正在跑的那套**（并行执行器 + manifest + 基线文档），
历史上直接从 `automation/e2e` 部分镜像而来，先保持原样不动。

本目录是**按业务归口新建的归档位**：后续新增的 WMS 脚本放这里，
`wms-manifest/` 里的存量脚本待其执行器改造时再一并迁入，避免现在动到正在验证的链路。

## 命名建议

- 用例脚本：`tc{用例号}-{场景}.js`，如 `tc164-fullbox-clear-mode.js`
- 核对脚本：`{对象}-{动作}.js`，如 `plan-db-compare.js`、`box-recon-final.py`
- 公共库：放同目录 `lib-*.js`，或以 `lib/` 子目录收纳

## 注意

- 脚本里的绝对路径目前写死了 `C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/...`，
  迁入本目录后需要同步改路径，或改为相对路径。
- **不要放** DB 口令、token、浏览器 profile（`.gitignore` 已对 `公司包/skills/wms-*` 设卡）。
