# stock-analysis-brief

[![test](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml/badge.svg)](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml)

[English](README.md) | 简体中文

一个 [Agent Skill](https://agentskills.io)：让 AI agent 为一只上市股票写一份研究简报，涵盖基本面、估值、技术指标、支撑与压力位、分析师共识和近期新闻。

- **四个市场：** 美股、澳股（ASX）、港股、沪深 A 股。
- **不用装任何东西：** 只有一个零依赖的脚本，需要 Node.js 18 或更新版本，不需要 API key，也不需要安装任何包。
- **数字是真实取来的：** 脚本负责取数和计算指标，agent 只负责阅读和撰写。简报里的每个数字都来自脚本的输出。
- **不是投资建议：** 简报给出倾向（偏多、中性、偏空）和理由，不告诉你买还是卖。见[免责声明](DISCLAIMER.md)。

## 使用

安装后，用自己的话向 agent 提问即可：

> 帮我分析一下贵州茅台
>
> 腾讯（0700.HK）的技术面怎么样？
>
> Analyse BHP on the ASX.

agent 用你提问的语言回答。一份简报包含这些章节：概览、基本面、估值、技术面、支撑与压力、消息面、分析师观点、技术评分、趋势判断、风险与机会、总结。

股票代码按平时的习惯写就行：

| 市场 | 示例 |
|---|---|
| 美股 | `AAPL`、`BRK.B`、`NASDAQ:AAPL` |
| 澳股 | `BHP.AX`、`ASX:BHP`，或写 `BHP` 并说明是澳股 |
| 港股 | `700`、`0700.HK`、`HKEX:700` |
| 沪深 | `600519`、`600519.SS`、`000333.SZ`、`SSE:600519` |

## 安装

skill 本体是 [`skills/stock-analysis-brief`](skills/stock-analysis-brief) 这个文件夹。下面每种装法的结果都是把它放到你的 agent 读取 skill 的位置。电脑上需要有 [Node.js](https://nodejs.org) 18 或更新版本。

### Claude Code

```
claude plugin marketplace add oliver-zhao/stock-analysis-brief
claude plugin install stock-analysis-brief@stock-analysis-brief
```

### Codex

```
codex plugin marketplace add oliver-zhao/stock-analysis-brief
codex plugin add stock-analysis-brief@stock-analysis-brief
```

然后开一个新会话。第二条命令也可以换成在 Codex 里打开 `/plugins`，安装 `stock-analysis-brief`。

### OpenClaw

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
openclaw skills install ./stock-analysis-brief/skills/stock-analysis-brief
```

更新已安装的版本：拉取仓库最新代码，再运行一次安装命令并加上 `--force`。

### OpenCode 及其他支持 Agent Skills 的 agent

把 skill 文件夹复制到 agent 会读取的 skills 目录。Codex、OpenCode、OpenClaw 和 DeepSeek Harness（`dsh`）都读 `~/.agents/skills`；OpenCode 还读 `~/.config/opencode/skills`，Claude Code 读 `~/.claude/skills`。

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
mkdir -p ~/.agents/skills
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.agents/skills/
```

其他 agent（例如 WorkBuddy，它从 `~/.workbuddy/skills` 加载 skill）：把同一个文件夹复制到它加载 skill 的位置，具体位置见它的文档。

### 哪些已经实测

| Agent | 状态 |
|---|---|
| Claude Code 2.1 | 从本仓库以插件方式安装；直接提问即可触发 skill，已端到端跑通 |
| Codex CLI 0.171 | 两种安装方式都可用；直接提问即可触发 skill，已端到端跑通 |
| OpenCode 2.4 | 安装到 `~/.agents/skills`；直接提问即可触发 skill，已端到端跑通 |
| OpenClaw 2026.11 | 用上面的命令安装；直接提问即可触发 skill，已端到端跑通 |
| DeepSeek Harness 0.2 | 安装到 `~/.agents/skills`；直接提问即可触发 skill，已端到端跑通 |
| WorkBuddy 5.11 | 复制到 `~/.workbuddy/skills`；在请求里点名 skill 后已端到端跑通。不点名的一次尝试没有触发，WorkBuddy 用了自带的分析，所以请点名 |

欢迎在 issue 里反馈哪些能用、哪些不能用。

## 工作方式

```
你 ──► agent ──► node scripts/stock.mjs <代码> ──► JSON 数据包 ──► agent 撰写简报
```

脚本 [`stock.mjs`](skills/stock-analysis-brief/scripts/stock.mjs) 是单个文件，可以一次读完。

- 只访问 `query1.finance.yahoo.com`、`query2.finance.yahoo.com`、`fc.yahoo.com` 和 `feeds.finance.yahoo.com`。
- 一次分析正常发 5 个请求（日线 1 个、基本面 3 个、新闻 1 个）；某一步失败会重试，最坏情况 11 个。
- 不读取环境变量，不写文件，不启动其他程序。
- 基本面或新闻取不到时，仍然返回技术面数据，并写明缺了什么、为什么。

也可以自己直接运行：

```
node skills/stock-analysis-brief/scripts/stock.mjs 600519
```

输出内容见 [data-pack.md](skills/stock-analysis-brief/references/data-pack.md)，各指标和技术评分的算法见 [indicators.md](skills/stock-analysis-brief/references/indicators.md)（两份文档为英文）。

## 局限

- **数据可能延迟或有误。** 行情不是实时的。盘中最新一根日线是不完整的，脚本会注明。
- **A 股覆盖较薄。** 公司名是英文，没有交易所公告，新闻源里 A 股的新闻往往很少或很旧。不支持北交所。
- **新闻未经筛选。** 某只股票的新闻源里混有大盘和其他公司的新闻；说明文件要求 agent 只采用相关的。
- **币种混用。** 有些公司的财报货币和股票交易货币不同。数据包会注明，并指出哪些比率受影响。
- **数据源可能变动。** 脚本用的不是有文档的公开 API，这些接口以前改过，以后也可能失效。
- **文字由语言模型撰写。** 可能读错或漏掉内容。

## 数据来源与条款

数据来自 Yahoo Finance，在你运行 skill 时由你的电脑去取。本项目与 Yahoo 无关联，也未获其认可；本项目只分发代码，不分发数据。你使用 Yahoo 的服务须遵守它的服务条款，是否合规由你自己负责。这个 skill 是为一次看一只股票设计的：不要用它批量采集数据，也不要再分发数据。

## 免责声明

仅供参考，不构成投资建议，也不构成买卖任何证券的推荐。完整内容见[免责声明](DISCLAIMER.md)。

## 开发

```
node --test tests/*.test.mjs
```

测试不需要联网，也不需要安装任何包。指标结果与一份独立实现在合成数据上的结果逐点比对；仓库里不存放任何真实行情数据。

## 许可证

[MIT](LICENSE)
