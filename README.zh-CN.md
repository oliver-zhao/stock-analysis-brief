# stock-analysis-brief

[![test](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml/badge.svg)](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml)

[English](README.md) | 简体中文

两个 [Agent Skill](https://agentskills.io)：让 AI agent 自己取行情数据，再据此写简报。

| Skill | 写什么 |
|---|---|
| [`stock-analysis-brief`](skills/stock-analysis-brief) | 一只上市股票的研究简报：基本面、估值、技术指标、支撑与压力位、分析师共识和近期新闻 |
| [`market-close-brief`](skills/market-close-brief) | 一个市场的收盘简报：主要指数、板块、个股异动、跨资产、新闻和基准指数的技术面 |

- **四个市场：** 美股、澳股（ASX）、港股、沪深 A 股。
- **六家 agent：** Claude Code、Codex、OpenCode、OpenClaw、DeepSeek Harness、WorkBuddy；两个 skill 各自[实测过哪些](#哪些已经实测)见下文。其他支持 Agent Skills 的 agent 应该也能用。
- **零依赖：** 每个 skill 只有一个脚本，需要 Node.js 18 或更新版本，不需要 API key，也不需要安装任何包。
- **数字是真实取来的：** 脚本负责取数和计算，agent 只负责阅读和撰写。简报里的每个数字都来自脚本的输出。
- **不是投资建议：** 简报给出倾向（偏多、中性、偏空）和理由，不告诉你买还是卖。见[免责声明](DISCLAIMER.md)。

## 个股简报包含什么

一份完整的简报有一个标题区和十一节。可以看一份用虚构数据写成的[完整示例](examples/sample-brief.zh-CN.md)。

| 章节 | 内容 |
|---|---|
| 标题区 | 公司名、交易所、币种、现价和当日涨跌、最后一根日线的日期，方便你一眼发现查错了股票 |
| 1. 概览 | 公司做什么、规模、股价所处位置，以及整体观点和置信度（低、中、高） |
| 2. 基本面 | 营收、利润率、净资产收益率、增长、现金流、现金与债务、股息 |
| 3. 估值 | 市盈率（滚动和前瞻）、PEG、市净率、市销率、EV/EBITDA |
| 4. 技术面 | 趋势、动能、波动、成交量各项读数，以及它们之间的矛盾 |
| 5. 支撑与压力 | 上下两侧最近的价位、距现价多远、各自是什么 |
| 6. 消息面 | 与公司相关的近期新闻，附日期、来源和链接 |
| 7. 分析师观点 | 共识评级、分析师人数、目标价的均值、中位数、最高和最低 |
| 8. 技术评分 | 一个 -1 到 1 的数字和它的六个分项 |
| 9. 趋势判断 | 短期和中期的倾向，以及什么情况会改变判断 |
| 10. 风险与机会 | 两个短列表，每一条都对应一个数字、一个价位或一条新闻 |
| 11. 总结 | 观点、主要理由、最该盯的一件事 |

简报末尾是数据来源、数据日期和免责声明。某一节的数据没取到时，会写“无数据”和原因。

**计算的指标：** EMA 20、50、200；日线和周线 RSI(14)；MACD(12, 26, 9)；布林带(20, 2)；ATR(14)；ADX(14) 及 +DI、-DI；随机指标(14, 3, 3)；唐奇安通道(20)；一目均衡的转换线和基准线；Chaikin 资金流(20)；量比；52 周和 3 个月的高低点；近 1、3、6、12 个月的涨跌幅。

**技术评分**是本工具自己的算术，不是第三方评级：六项读数（EMA 趋势、MACD、RSI、ADX、随机指标、CMF）各自映射到 -1 到 1，再等权平均。0.25 及以上标为偏多，-0.25 及以下标为偏空。它只反映趋势和动能。公式见 [indicators.md](skills/stock-analysis-brief/references/indicators.md)。

## 收盘简报包含什么

一份完整的收盘简报有一个标题区和八节。可以看一份用虚构数据写成的[完整示例](examples/sample-market-brief.zh-CN.md)。

| 章节 | 内容 |
|---|---|
| 标题区 | 市场、交易日、基准指数的收盘和涨跌，方便你一眼发现看错了市场或日期不对 |
| 1. 概览 | 一段话概括当天，以及整体倾向和置信度（低、中、高） |
| 2. 主要指数 | 收盘、涨跌、近 5 日、1 个月、3 个月、年初至今、1 年的表现，距 52 周高点的幅度 |
| 3. 板块表现 | 上涨和下跌的板块数，每个板块当日、近 5 日、近 1 个月的涨跌 |
| 4. 个股异动 | 涨幅榜、跌幅榜、成交活跃榜，已滤掉市值小、成交清淡的股票 |
| 5. 跨资产 | 与该市场相关的波动率、国债收益率、美元、汇率和大宗商品，各自带日期；不是本市场收盘时刻读数的会标明 |
| 6. 消息面 | 与市场相关的新闻，附日期、来源和链接 |
| 7. 基准指数技术面 | 基准指数相对 20、50、200 日均线的位置，RSI(14)，52 周区间，量比，最近的价位 |
| 8. 接下来留意什么 | 几个来自数据的价位和事实，不做预测 |

简报末尾是数据来源、交易日和免责声明。某一节的数据没取到时，会写“无数据”和原因。

各市场的构成：

| 市场 | 指数 | 板块 | 个股榜单 |
|---|---|---|---|
| 美股 | 标普 500（基准）、纳斯达克综合、道琼斯工业、罗素 2000 | 11 个行业 ETF（代理） | 涨幅榜、跌幅榜、成交活跃榜 |
| 澳股 | 标普/澳证 200（基准）、普通股指数、小型股指数 | 11 个标普/澳证 200 行业指数 | 涨幅榜、跌幅榜、成交活跃榜 |
| 港股 | 恒生指数（基准）、国企指数、恒生科技 | 4 个恒生分类指数 | 涨幅榜、跌幅榜、成交活跃榜 |
| 沪深 | 上证指数（基准）、深证成指、沪深 300、创业板指、科创 50 | 12 个行业 ETF（代理） | 只有成交活跃榜 |

它不提供市场宽度（上涨、下跌家数）：数据源没有这个统计，简报会如实说明，不会去猜。

## 使用

安装后，用自己的话向 agent 提问即可：

> 帮我分析一下贵州茅台
>
> 腾讯（0700.HK）的技术面怎么样？
>
> Analyse BHP on the ASX.

- agent 用你提问的语言回答。
- 只想看一部分就直接说：“只看技术面”“快速看一下”“只要估值”。
- 说“给我原始数据”，agent 会直接返回脚本的输出，不写简报。
- 如果 agent 没有自己用上这个 skill，就点名：“用 stock-analysis-brief 技能分析……”。
- 一次只看一只股票。它不做多只股票的筛选，不管理组合，不下单；你问“该不该买”，它会先说明不提供这类建议，再给出倾向和相关事实。

要收盘简报时，说清是哪个市场：

> 写一份今天港股的收盘简报
>
> A 股今天大盘如何？
>
> 今天美股收盘怎么样？
>
> ASX market wrap, please.

- 一份简报只写一个市场：美股、澳股、港股或沪深。
- 它写的是已经收盘的交易日。盘中来问，它会说明尚未收盘、数字不完整；它不是实时行情工具。收盘后两小时内来问，它会说明刚收盘、数字可能还不是最终收盘值。
- 如果 agent 没有自己用上这个 skill，就点名：“用 market-close-brief 技能”。
- 问一只股票用的是 `stock-analysis-brief`，问整个市场用的是 `market-close-brief`。

股票代码按平时的习惯写就行：

| 市场 | 示例 |
|---|---|
| 美股 | `AAPL`、`BRK.B`、`NASDAQ:AAPL` |
| 澳股 | `BHP.AX`、`ASX:BHP`，或写 `BHP` 并说明是澳股 |
| 港股 | `700`、`0700.HK`、`HKEX:700` |
| 沪深 | `600519`、`600519.SS`、`000333.SZ`、`SSE:600519` |

## 安装

skill 本体是 [`skills/stock-analysis-brief`](skills/stock-analysis-brief) 和 [`skills/market-close-brief`](skills/market-close-brief) 这两个文件夹。两者各自独立，可以只装一个，也可以都装。下面每种装法的结果都是把它们放到你的 agent 读取 skill 的位置；Claude Code 和 Codex 的插件安装会把两个一起装上。

电脑上需要有 [Node.js](https://nodejs.org) 18 或更新版本，并且在 PATH 里。用 `node --version` 检查。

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
openclaw skills install ./stock-analysis-brief/skills/market-close-brief
```

### OpenCode 和 DeepSeek Harness

两者都读 `~/.agents/skills`（Codex 和 OpenClaw 也读）。把 skill 文件夹复制过去：

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
mkdir -p ~/.agents/skills
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.agents/skills/
cp -R stock-analysis-brief/skills/market-close-brief ~/.agents/skills/
```

OpenCode 还读 `~/.config/opencode/skills`。

### WorkBuddy

WorkBuddy 从 `~/.workbuddy/skills` 加载 skill：

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.workbuddy/skills/
cp -R stock-analysis-brief/skills/market-close-brief ~/.workbuddy/skills/
```

在 WorkBuddy 的技能列表里确认这两个技能已开启，提问时点名要用的技能。不点名的话，WorkBuddy 可能用它自带的股票分析来回答。

### 其他 agent

把同样的文件夹复制到你的 agent 加载 skill 的位置，具体位置见它的文档。例如 Claude Code 也读 `~/.claude/skills`。

### Windows

Claude Code 和 Codex 的插件命令相同。复制安装对应的 PowerShell 写法是：

```
New-Item -ItemType Directory -Force "$HOME\.agents\skills"
Copy-Item -Recurse stock-analysis-brief\skills\stock-analysis-brief "$HOME\.agents\skills\"
Copy-Item -Recurse stock-analysis-brief\skills\market-close-brief "$HOME\.agents\skills\"
```

脚本的测试在 CI 里跑过 Windows。在 Windows 上把它装进 agent，本项目没有试过。

### 更新与卸载

| Agent | 更新 | 卸载 |
|---|---|---|
| Claude Code | 先 `claude plugin marketplace update stock-analysis-brief`，再 `claude plugin update stock-analysis-brief@stock-analysis-brief` | `claude plugin uninstall stock-analysis-brief@stock-analysis-brief` |
| Codex | 先 `codex plugin marketplace upgrade`，再运行一次 `codex plugin add` 那条命令 | `codex plugin remove stock-analysis-brief@stock-analysis-brief` |
| OpenClaw | 在克隆的仓库里 `git pull`，再运行一次安装命令并加上 `--force` | 删除 `~/.openclaw/workspace/skills/stock-analysis-brief` 和 `~/.openclaw/workspace/skills/market-close-brief` |
| 复制安装 | 在克隆的仓库里 `git pull`，再复制一次文件夹 | 删除复制过去的文件夹 |

### 哪些已经实测

`stock-analysis-brief` 的实测日期为 2026 年 12 月 2 日和 3 日：Claude Code、Codex、WorkBuddy 在 macOS 上；OpenCode、OpenClaw、DeepSeek Harness 在 Ubuntu 24.04 上。

| Agent | 状态 |
|---|---|
| Claude Code 2.1 | 从本仓库以插件方式安装；直接提问即可触发 skill，已端到端跑通 |
| Codex CLI 0.171 | 两种安装方式都可用；直接提问即可触发 skill，已端到端跑通 |
| OpenCode 2.4 | 安装到 `~/.agents/skills`；直接提问即可触发 skill，已端到端跑通 |
| OpenClaw 2026.11 | 用上面的命令安装；直接提问即可触发 skill，已端到端跑通 |
| DeepSeek Harness 0.2 | 安装到 `~/.agents/skills`；直接提问即可触发 skill，已端到端跑通 |
| WorkBuddy 5.11 | 复制到 `~/.workbuddy/skills`；在请求里点名 skill 后已端到端跑通。不点名的一次尝试没有触发，WorkBuddy 用了自带的分析，所以请点名 |

`market-close-brief` 的实测日期为 2026 年 12 月 4 日，在 Ubuntu 24.04 上测了 Claude Code 2.1、OpenCode 2.4 和 OpenClaw 2026.11：三家都是直接提问即可触发 skill 并端到端跑通，问单只股票时仍然用的是 `stock-analysis-brief`；三家合起来覆盖了全部四个市场。Codex、DeepSeek Harness 和 WorkBuddy 还没有测过。

欢迎在 issue 里反馈哪些能用、哪些不能用。

## 工作方式

```
你 ──► agent ──► node scripts/stock.mjs <代码> ──► JSON 数据包 ──► agent 撰写简报
你 ──► agent ──► node scripts/market.mjs <市场> ──► JSON 数据包 ──► agent 撰写简报
```

每个 skill 各有一个脚本，都是单个文件，可以一次读完：[`stock.mjs`](skills/stock-analysis-brief/scripts/stock.mjs) 和 [`market.mjs`](skills/market-close-brief/scripts/market.mjs)。两者互不引用，所以只复制其中一个 skill 的文件夹也能用。

- `stock.mjs` 只访问 `query1.finance.yahoo.com`、`query2.finance.yahoo.com`、`fc.yahoo.com` 和 `feeds.finance.yahoo.com`。
- `market.mjs` 只访问 `query1.finance.yahoo.com`、`query2.finance.yahoo.com` 和 `feeds.finance.yahoo.com`。
- 两个脚本都会跟随重定向（`fetch` 的默认行为），所以上面两份清单成立的前提是 Yahoo 不把请求重定向到别的主机。实测中没有见到重定向。
- 一次个股分析正常发 5 个请求（日线 1 个、基本面 3 个、新闻 1 个）；某一步失败会重试，最坏情况 11 个。
- 一次收盘简报正常发 8 到 9 个请求（指数日线 3 到 5 个、板块和跨资产 1 个、个股榜单 1 到 3 个、新闻 1 个），同时在途不超过 4 个；某一步失败会重试，一次运行最多 15 个。
- 发出去的只有股票代码，或该市场的指数、板块序列和榜单的代码。没有账号，没有 key，你和 agent 的对话内容不会进入请求。
- 不读取环境变量，不写文件，不启动其他程序。
- 某一部分取不到时，脚本仍然返回其余部分，并写明缺了什么、为什么。只有个股的日线、或市场基准指数的日线是不可缺少的。

也可以自己直接运行：

```
node skills/stock-analysis-brief/scripts/stock.mjs 600519
node skills/market-close-brief/scripts/market.mjs cn
```

`stock.mjs` 的选项：`--market us|au|hk|cn` 指定市场，`--no-fundamentals` 和 `--no-news` 跳过对应部分，`--compact` 把 JSON 输出成一行，`--help` 列出全部选项。输出内容见 [data-pack.md](skills/stock-analysis-brief/references/data-pack.md)，各指标和技术评分的算法见 [indicators.md](skills/stock-analysis-brief/references/indicators.md)。

`market.mjs` 接受一个市场：`us`、`au`、`hk` 或 `cn`。选项：`--no-movers` 和 `--no-news` 跳过对应部分，`--compact` 把 JSON 输出成一行，`--help` 列出全部选项。输出内容见 [data-pack.md](skills/market-close-brief/references/data-pack.md)。

这几份参考文档是英文的。

## 出问题怎么办

- **agent 没用这个 skill 就回答了。** 在请求里点名：“用 stock-analysis-brief 技能”或“用 market-close-brief 技能”。确认 skill 已安装并开启，安装后要开一个新会话。
- **提示 “node: command not found”，或 agent 说没有 Node.js。** 安装 Node.js 18 或更新版本，并确认在 agent 执行命令的那个环境里 `node --version` 能运行。Node.js 版本过低时，`market.mjs` 会报 `error[runtime]` 并以退出码 6 结束。
- **提示 “Could not reach ... yahoo.com”。** 脚本需要能直接访问 Yahoo Finance，而有些网络访问不了（Yahoo 已于 2021 年停止在中国大陆的服务）。脚本自己不会走系统代理。Node.js 24 或更新版本可以同时设置 `NODE_USE_ENV_PROXY=1` 和 `HTTPS_PROXY`，让 Node 通过你的代理发请求。本项目没有在 Yahoo 被屏蔽的网络下测试过这个 skill。
- **提示 “rate_limited”。** Yahoo 暂时拒绝请求，等几分钟再试。
- **某一节写着“无数据”。** 简报会说明原因。基本面和新闻比行情更容易取不到，技术面部分仍然可用。
- **某个数字看着不对。** 自己运行一次脚本（见上文）对比。脚本输出是对的而简报不对，就是模型读错了。

## 局限

- **数据可能延迟或有误。** 行情不是实时的。盘中最新一根日线是不完整的，脚本会注明。
- **A 股覆盖较薄。** 公司名是英文，没有交易所公告，新闻源里 A 股的新闻往往很少或很旧。不支持北交所。
- **新闻未经筛选。** 某只股票的新闻源里混有大盘和其他公司的新闻；说明文件要求 agent 只采用相关的。
- **币种混用。** 有些公司的财报货币和股票交易货币不同。数据包会注明，并指出哪些比率受影响。
- **数据源可能变动。** 脚本用的不是有文档的公开 API，这些接口以前改过，以后也可能失效。
- **文字由语言模型撰写。** 可能读错或漏掉内容，对报告格式遵守到什么程度也取决于模型。

收盘简报另有这些局限：

- **没有市场宽度。** 数据源没有上涨、下跌家数的统计。简报统计的是板块个数，给出的是筛选后的个股榜单，并会说明这两样都不是宽度。
- **有些指数只有一根日线。** 沪深 300、创业板指、科创 50 和恒生科技，数据源只返回最新一天。简报只给它们的收盘价和数据源报价自带的涨跌幅（会注明），别的不给。
- **板块口径不一。** 美股和沪深的板块是行业 ETF 代理；沪深那 12 只 ETF 并不覆盖所有行业。港股只有四个大类分类指数。
- **个股榜单经过筛选，沪深更少。** 市值和成交额低于门槛的股票被排除，门槛会写在简报里。沪深只有成交活跃榜。
- **跨资产各有各的日期，有些不是收盘时刻的数字。** 对亚洲和澳洲市场，美国那几项是美国上一个交易日的数字。汇率、美元指数、期货和比特币全天交易：给出的是取数那一刻的数字，包含股市收盘之后的交易，晚些再问数字会变。简报会标明这些条目，也不拿它们解释当天的涨跌。没有铁矿石价格：数据源的那个序列不可靠。
- **刚收盘时的数字可能不是最终值。** 脚本按本机时钟和数据源给出的交易时段判断是否收盘，而数据源的报价可能滞后。收盘时间过后的两小时内，简报会说明这一点。实际滞后多少，没有实测过。
- **指数成交量不齐。** 数据源不给、当天的还没公布、前后单位不一致、或者照搬了另一个指数的数字（罗素 2000 就是这样）时，简报不给量比，并说明原因。
- **新闻来自基准指数的新闻源。** 其中不少是个股或泛泛的理财文章；港股的是中文标题。

## 数据来源与条款

数据来自 Yahoo Finance，在你运行 skill 时由你的电脑去取。本项目与 Yahoo 无关联，也未获其认可；本项目只分发代码，不分发数据。你使用 Yahoo 的服务须遵守它的服务条款，是否合规由你自己负责。这两个 skill 是为一次看一只股票、一个市场设计的：不要用它们批量采集数据，也不要再分发数据。

## 免责声明

仅供参考，不构成投资建议，也不构成买卖任何证券的推荐。完整内容见[免责声明](DISCLAIMER.md)。

## 开发

```
node --test tests/*.test.mjs
```

测试不需要联网，也不需要安装任何包。指标结果与一份独立实现在合成数据上的结果逐点比对；仓库里不存放任何真实行情数据。

版本号在 [package.json](package.json) 里。改动记录见[提交历史](https://github.com/oliver-zhao/stock-analysis-brief/commits/main)。

## 许可证

[MIT](LICENSE)
