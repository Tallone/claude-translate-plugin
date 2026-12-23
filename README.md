# bilingual

用中文写 prompt，用英文和 Claude 对话的 Claude Code 插件。回复保留英文原文，并在每段下面显示中文译文。

> A Claude Code plugin: write prompts in Chinese and send them in English; read replies with a Chinese translation under each paragraph.

## 效果

写 prompt 时，按 `Alt+E` 把草稿换成英文：

```text
> 帮我看看 parse() 为什么会漏掉最后一行
                  ↓ Alt+E
> Help me figure out why parse() drops the last line
```

读回复时，按 `Alt+R` 在每段下面显示译文，代码块保持原样：

```text
● The bug is in `parse()`.
  问题在 `parse()`。

  const a = 1

  - First item
  - Second item
  - 第一项
  - 第二项
```

以上为示意，实际译文由模型生成，界面上的译文颜色较浅。

## 安装

```sh
claude plugin marketplace add Tallone/claude-translate-plugin
claude plugin install bilingual@bilingual-kaiten
```

已经打开的会话运行 `/reload-plugins` 后生效。

插件基于 Claude Code 2.1.357 开发和测试，更早的版本没有验证过。

## 用法

| 操作 | 作用 |
| --- | --- |
| `Alt+E` | 把输入框里的中文草稿翻译成英文，确认后按回车发送。再按一次换回中文。 |
| `Alt+R` 或 `/tr` | 在最新一条回复的每段下面显示中文译文。再按一次收起。 |

快捷键需要终端把 Alt（macOS 上是 Option）作为 Meta 键发送。如果快捷键没有反应，可以用 `/tr` 代替 `Alt+R`，用[选项](#选项)里的“回车时自动翻译 prompt”代替 `Alt+E`。

### 翻译 prompt

- 代码、命令、文件路径、URL、`@` 引用，以及 `[Pasted text #1]`、`[Image #1]` 这类占位符会要求模型原样保留。译文如果丢了占位符，按翻译失败处理。
- `Alt+E` 翻译失败时，输入框内容不变。翻译期间如果你继续输入，也不会被译文覆盖。
- 自动翻译失败时，按原文发送并给出提示。斜杠命令和不含中文的 prompt 不会被翻译。

### 翻译回复

- 译文只画在界面上，不会进入对话，也不占用上下文。
- 译文逐段显示，不用等整条回复翻译完。
- 代码块和以中文为主的段落不翻译。
- 翻译中断或不完整时会显示提示，再按一次 `Alt+R` 重试。

## 选项

在 `/config` 里搜索 `bilingual` 修改：

| 选项 | 默认 | 作用 |
| --- | --- | --- |
| 回车时自动翻译 prompt | 关 | 按回车时自动把含中文的 prompt 翻译成英文再发送。超过 6000 字符的按原文发送。 |
| 自动翻译回复 | 关 | 每次回复结束后自动显示译文。 |
| 翻译模型 | `haiku` | 翻译用的模型，可选 `haiku` 或 `sonnet`。 |
| 翻译 effort | `low` | 可选 `low`、`medium` 或 `high`。越低越快、越省。 |

## 用量

翻译通过当前 Claude Code 会话的账号调用模型，会计入用量。两个自动翻译选项默认关闭，只有按下快捷键或运行 `/tr` 时才会调用。打开后，每条含中文的 prompt、每次含英文的回复各多一次模型调用。

## 开发

```sh
git clone https://github.com/Tallone/claude-translate-plugin.git
cd claude-translate-plugin

claude --plugin-dir .       # 临时加载插件试用
claude plugin validate .    # 校验插件
claude plugin test .        # 运行测试
```

| 路径 | 内容 |
| --- | --- |
| `.claude-plugin/plugin.json` | 插件清单和选项定义 |
| `hooks/register.tsx` | 快捷键、`/tr` 命令、自动翻译和译文的绘制 |
| `hooks/text.ts` | 翻译用的 prompt、回复分段和译文解析 |
| `hooks/register.test.tsx` | 测试 |
| `types/index.d.ts` | 插件状态的类型声明 |

`tsconfig.json` 引用的 `.claude-plugin/types/` 由 Claude Code 从本地文件夹加载插件时自动生成，不提交到仓库。刚 clone 下来时编辑器可能会报类型错误，加载一次插件后就会消失；校验和测试不受影响。

## 许可证

[MIT](LICENSE)
