# _过程件 · 一次性执行脚本归档区

> 建规：2026-12-17（仓内作业价格 R5/R6/R7 清理后立规）

## 规则

这个目录放**一次性执行过程脚本**（UI/CDP 驱动、单条用例探测、临时取数等）：
跑完即弃、不是交付物、不进总用例库、不进 `pw_layered/api_specs`。

```
_过程件/<需求名>_<阶段>_<日期>/
  例：_过程件/仓内作业价格_UI执行_20261216/
```

- **禁止**再把 `r5_* / ui_* / exp_* / add17_* / seg_* / log* / del*` 这类前缀脚本散落到
  `aiagentqa_test/` 根目录。
- 首次新建时在该目录写一行 `README.md` 说明来源（需求、日期、性质、生成脚本）。

## 放到别处的东西

| 类型 | 位置 |
|---|---|
| 公共库（被多个脚本 import） | `公司包/jt_exec/pw_layered/lib/`（现 4 个根目录库：biz_ui/qry_lib/ui_lib/ui_clicktab） |
| 正式自动化 spec（要沉淀） | `公司包/jt_exec/pw_layered/api_specs/_pending/` → deposit → 总库 `automation/<租户>/<菜单>/spec_TC-FIN-xxxxxx.js` |
| 执行证据 | `需求用例库/用例文件/<需求>分章/exec_ledger/evidence/` |
| 截图 | `公司包/jt_exec/pw_layered/shots/` |
| 用例册/分章/报告/缺陷包 | `需求用例库/用例文件/...` |

## 历史

- 2026-12-17：删掉根目录 287 个 R5/R6/R7 脚本（git 提交 `37c7067`，历史可取回）；
  保留 4 个公共库。删除理由：过程件不该占根目录 / 不该进交付视图。
