# 发布视图规则表示例

正式规则表属于内部资产（含内部域词的原文锚点），放在包外，由 `--rules` 传入。本目录只保留：

- `publish_rules.example.json`：合法 JSON 结构示例，可直接复制后修改；
- 本说明：操作语义、命令和字段解释。

## 结构

规则表对象以源文件名称为键，值为发布目标与操作列表：

```json
{
  "你的标准_v1.md": {
    "dst": "你的标准_通用版_v1.md",
    "ops": [
      ["rep", "原文锚点", "替换文"],
      ["drop_line", "^> 内部注记"],
      ["drop_block", "^<!-- internal:start -->$", "^<!-- internal:end -->$"],
      ["drop_section", "^##\\s*内部记录"]
    ]
  }
}
```

## 操作

每条规则为 `[操作, 参数...]`：

| 操作 | 参数 | 语义 |
|---|---|---|
| `rep` | 原文锚点、替换文 | 定点替换；弯引号/直引号形态自动归一化匹配 |
| `drop_line` | 正则 | 删除匹配行 |
| `drop_block` | 起始正则、结束正则 | 从起始行删除到结束模式前一行 |
| `drop_section` | 标题正则 | 删除该节，直到下一个一、二级标题 |

## 命令

```powershell
python -X utf8 手艺包\03_检查脚本\publish_standards.py --rules 公司包\publish_rules.json
python -X utf8 手艺包\03_检查脚本\publish_standards.py --rules 公司包\publish_rules.json --check
```

`--check` 会重新生成并核对发布视图；执行前应确认工作区干净，执行后检查差异。
