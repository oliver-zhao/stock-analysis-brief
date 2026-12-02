# stock-analysis-brief

[![test](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml/badge.svg)](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml)

English | [简体中文](README.zh-CN.md)

An [Agent Skill](https://agentskills.io) that lets an AI agent write a research
brief on one listed stock: fundamentals, valuation, technical indicators,
support and resistance levels, analyst consensus and recent news.

- **Four markets:** US, Australia (ASX), Hong Kong, and mainland China (Shanghai and Shenzhen).
- **Nothing to install:** one script with no dependencies. It needs Node.js 18 or newer, no API key and no packages.
- **Real numbers:** the script fetches the data and computes the indicators; the agent only reads and writes. Every figure in the brief comes from the script's output.
- **Not advice:** the brief gives a lean (bullish-leaning, neutral or bearish-leaning) with its reasons. It does not tell you to buy or sell. See the [disclaimer](DISCLAIMER.md).

## Use

After installing, ask your agent in your own words:

> Analyse BHP on the ASX.
>
> What do the technicals look like for 0700.HK?
>
> 帮我分析一下贵州茅台

The agent replies in the language you asked in. A brief has these sections:
overview, fundamentals, valuation, technicals, support and resistance, news,
analyst view, technical score, trend view, risks and opportunities, summary.

Stock codes can be written the way you usually write them:

| Market | Examples |
|---|---|
| US | `AAPL`, `BRK.B`, `NASDAQ:AAPL` |
| Australia | `BHP.AX`, `ASX:BHP`, or `BHP` with the market named |
| Hong Kong | `700`, `0700.HK`, `HKEX:700` |
| Shanghai, Shenzhen | `600519`, `600519.SS`, `000333.SZ`, `SSE:600519` |

## Install

The skill is the folder [`skills/stock-analysis-brief`](skills/stock-analysis-brief).
Every method below ends with that folder where your agent looks for skills.
You need [Node.js](https://nodejs.org) 18 or newer on your PATH.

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

Then start a new session. Instead of the second command you can open `/plugins` in Codex and install `stock-analysis-brief` there.

### OpenClaw

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
openclaw skills install ./stock-analysis-brief/skills/stock-analysis-brief
```

To update an existing install, pull the repository and run the install command again with `--force`.

### OpenCode and other agents that read Agent Skills

Copy the skill folder into a skills directory your agent reads. `~/.agents/skills`
is read by Codex, OpenCode, OpenClaw and DeepSeek Harness (`dsh`); OpenCode also reads
`~/.config/opencode/skills`, and Claude Code reads `~/.claude/skills`.

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
mkdir -p ~/.agents/skills
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.agents/skills/
```

For other agents (for example WorkBuddy, which loads skills from
`~/.workbuddy/skills`), copy the same folder to wherever that agent loads skills
from; see its documentation.

### Which of these have been tested

| Agent | Status |
|---|---|
| Claude Code 2.1 | Installed from this repository as a plugin; the skill was picked up from a plain question and run end to end |
| Codex CLI 0.171 | Both install routes work; the skill was picked up from a plain question and run end to end |
| OpenCode 2.4 | Installed in `~/.agents/skills`; the skill was picked up from a plain question and run end to end |
| OpenClaw 2026.11 | Installed with the command above; the skill was picked up from a plain question and run end to end |
| DeepSeek Harness 0.2 | Installed in `~/.agents/skills`; the skill was picked up from a plain question and run end to end |
| WorkBuddy 5.11 | Copied into `~/.workbuddy/skills`; run end to end when the skill was named in the request. In one try without naming it, WorkBuddy used its own built-in analysis instead, so name the skill |

Reports of what works and what does not are welcome in the issues.

## How it works

```
you ──► agent ──► node scripts/stock.mjs <code> ──► JSON data pack ──► agent writes the brief
```

The script [`stock.mjs`](skills/stock-analysis-brief/scripts/stock.mjs) is a
single file you can read in one sitting.

- It contacts only `query1.finance.yahoo.com`, `query2.finance.yahoo.com`,
  `fc.yahoo.com` and `feeds.finance.yahoo.com`.
- One analysis normally makes 5 requests (price history 1, fundamentals 3,
  news 1). Failed steps are retried; the worst case is 11.
- It reads no environment variables, writes no files and starts no other
  programs.
- If fundamentals or news cannot be fetched, it still returns the technical
  data and says what is missing and why.

You can run it yourself:

```
node skills/stock-analysis-brief/scripts/stock.mjs BHP --market au
```

What the output contains is described in
[data-pack.md](skills/stock-analysis-brief/references/data-pack.md), and how
each indicator and the technical score is calculated in
[indicators.md](skills/stock-analysis-brief/references/indicators.md).

## Limitations

- **Data can be delayed or wrong.** Quotes are not real time. During a trading
  session the latest bar is partial, and the script says so.
- **Mainland China coverage is thinner.** Company names come back in English,
  there are no exchange announcements, and the news feed often has few or old
  headlines for A-shares. The Beijing Stock Exchange is not supported.
- **News is unfiltered.** The feed for a symbol mixes in headlines about the
  wider market and other companies; the agent is told to use only relevant ones.
- **Mixed currencies.** Some companies report in a different currency from the
  one their shares trade in. The data pack flags this and names the ratios that
  are affected.
- **The data source can change.** The script uses web endpoints that are not a
  documented public API. They have changed before and can stop working.
- **The writing is done by a language model.** It can misread or omit things.

## Data source and terms

Data comes from Yahoo Finance and is fetched from your machine when you run the
skill. This project is not affiliated with or endorsed by Yahoo, and it
distributes code, not data. Yahoo's terms of service apply to your use; whether
your use complies with them is your responsibility. The skill is built for
looking at one stock at a time: do not use it to collect data in bulk or to
redistribute data.

## Disclaimer

For information only. Not investment advice, and not a recommendation to buy or
sell any security. Read the full [disclaimer](DISCLAIMER.md).

## Development

```
node --test tests/*.test.mjs
```

The tests need no network and no packages. Indicator results are compared with
an independent reference computed on synthetic data; no real market data is
stored in this repository.

## License

[MIT](LICENSE)
