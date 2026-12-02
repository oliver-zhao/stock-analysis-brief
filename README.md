# stock-analysis-brief

[![test](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml/badge.svg)](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml)

English | [简体中文](README.zh-CN.md)

An [Agent Skill](https://agentskills.io) that lets an AI agent write a research
brief on one listed stock: fundamentals, valuation, technical indicators,
support and resistance levels, analyst consensus and recent news.

- **Four markets:** US, Australia (ASX), Hong Kong, and mainland China (Shanghai and Shenzhen).
- **Six agents:** Claude Code, Codex, OpenCode, OpenClaw, DeepSeek Harness and WorkBuddy, all [tested](#which-of-these-have-been-tested). Other agents that read Agent Skills should work too.
- **No dependencies:** one script. It needs Node.js 18 or newer, no API key and no packages.
- **Real numbers:** the script fetches the data and computes the indicators; the agent only reads and writes. Every figure in the brief comes from the script's output.
- **Not advice:** the brief gives a lean (bullish-leaning, neutral or bearish-leaning) with its reasons. It does not tell you to buy or sell. See the [disclaimer](DISCLAIMER.md).

## What a brief contains

A full brief has a header and eleven sections. See a
[complete example](examples/sample-brief.md) written from made-up data.

| Section | What is in it |
|---|---|
| Header | Company name, exchange, currency, price and daily change, date of the last price bar, so you can catch a wrong stock at once |
| 1. Overview | What the company does, its size, where the price stands, and the overall view with a confidence of low, medium or high |
| 2. Fundamentals | Revenue, margins, return on equity, growth, cash flow, cash and debt, dividend |
| 3. Valuation | P/E (trailing and forward), PEG, price to book, price to sales, EV/EBITDA |
| 4. Technicals | Trend, momentum, volatility and volume readings, and where they conflict |
| 5. Support and resistance | Nearest price levels on each side, how far away they are and what each one is |
| 6. News | Recent headlines that concern the company, with date, publisher and link |
| 7. Analyst view | Consensus rating, number of analysts, mean, median, high and low price targets |
| 8. Technical score | One number from -1 to 1 with its six components |
| 9. Trend view | Short-term and medium-term lean, and what would change it |
| 10. Risks and opportunities | Two short lists, each item tied to a figure, a level or a headline |
| 11. Summary | The view, the main reasons and the main thing to watch |

The brief ends with the data source, the date of the data and a disclaimer.
A section whose data could not be fetched says "no data" and why.

**Indicators computed:** EMA 20, 50 and 200; RSI(14) daily and weekly; MACD
(12, 26, 9); Bollinger bands (20, 2); ATR(14); ADX(14) with +DI and -DI;
stochastic (14, 3, 3); Donchian channel (20); Ichimoku conversion and base
lines; Chaikin Money Flow (20); relative volume; 52-week and 3-month highs and
lows; performance over 1, 3, 6 and 12 months.

**The technical score** is this tool's own arithmetic, not a third-party
rating: six readings (EMA trend, MACD, RSI, ADX, stochastic, CMF) are each
mapped to the range -1 to 1 and averaged with equal weight. 0.25 or above is
labelled bullish, -0.25 or below bearish. It covers trend and momentum only.
The formulas are in
[indicators.md](skills/stock-analysis-brief/references/indicators.md).

## Use

After installing, ask your agent in your own words:

> Analyse BHP on the ASX.
>
> What do the technicals look like for 0700.HK?
>
> 帮我分析一下贵州茅台

- The agent replies in the language you asked in.
- Ask for a part and you get that part: "just the technicals", "a quick look",
  "only the valuation".
- Ask for "the raw data" and the agent returns the script's output instead of
  a brief.
- If the agent does not pick the skill up by itself, name it: "use the
  stock-analysis-brief skill to analyse ...".
- One stock at a time. It does not screen many stocks, manage a portfolio or
  place orders, and if you ask "should I buy?" it says it gives no such
  advice and then gives the lean and the facts.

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

You need [Node.js](https://nodejs.org) 18 or newer on your PATH. Check with
`node --version`.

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

### OpenCode and DeepSeek Harness

Both read `~/.agents/skills`, as do Codex and OpenClaw. Copy the skill folder
there:

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
mkdir -p ~/.agents/skills
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.agents/skills/
```

OpenCode also reads `~/.config/opencode/skills`.

### WorkBuddy

WorkBuddy loads skills from `~/.workbuddy/skills`:

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.workbuddy/skills/
```

Check that `stock-analysis-brief` is switched on in WorkBuddy's skill list, and
name the skill when you ask. Without the name WorkBuddy may answer from its own
built-in stock analysis instead.

### Other agents

Copy the same folder to wherever your agent loads skills from; see its
documentation. Claude Code, for example, also reads `~/.claude/skills`.

### Windows

The plugin commands for Claude Code and Codex are the same. For the copy
installs, the PowerShell equivalent is:

```
New-Item -ItemType Directory -Force "$HOME\.agents\skills"
Copy-Item -Recurse stock-analysis-brief\skills\stock-analysis-brief "$HOME\.agents\skills\"
```

The script's tests run on Windows in CI. Installing into an agent on Windows
has not been tried by this project.

### Updating and removing

| Agent | Update | Remove |
|---|---|---|
| Claude Code | `claude plugin marketplace update stock-analysis-brief`, then `claude plugin update stock-analysis-brief@stock-analysis-brief` | `claude plugin uninstall stock-analysis-brief@stock-analysis-brief` |
| Codex | `codex plugin marketplace upgrade`, then the `codex plugin add` command again | `codex plugin remove stock-analysis-brief@stock-analysis-brief` |
| OpenClaw | `git pull` in the cloned repository, then the install command again with `--force` | Delete `~/.openclaw/workspace/skills/stock-analysis-brief` |
| Copy installs | `git pull` in the cloned repository, then copy the folder again | Delete the copied folder |

### Which of these have been tested

Tested on 2 and 3 December 2026: Claude Code, Codex and WorkBuddy on macOS;
OpenCode, OpenClaw and DeepSeek Harness on Ubuntu 24.04.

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
- What it sends is the stock code. It has no account and no key, and nothing
  from your conversation goes into the requests.
- It reads no environment variables, writes no files and starts no other
  programs.
- If fundamentals or news cannot be fetched, it still returns the technical
  data and says what is missing and why.

You can run it yourself:

```
node skills/stock-analysis-brief/scripts/stock.mjs BHP --market au
```

Options: `--market us|au|hk|cn` names the market, `--no-fundamentals` and
`--no-news` skip a section, `--compact` prints the JSON on one line, `--help`
lists them.

What the output contains is described in
[data-pack.md](skills/stock-analysis-brief/references/data-pack.md), and how
each indicator and the technical score is calculated in
[indicators.md](skills/stock-analysis-brief/references/indicators.md).

## If something goes wrong

- **The agent answers without using the skill.** Name it in your request:
  "use the stock-analysis-brief skill". Check that the skill is installed and
  switched on, and start a new session after installing.
- **"node: command not found", or the agent says Node.js is missing.** Install
  Node.js 18 or newer and make sure `node --version` works in the same
  environment the agent runs commands in.
- **"Could not reach ... yahoo.com".** The script needs direct access to
  Yahoo Finance, which is not reachable from every network (Yahoo withdrew its services from
  mainland China in 2021). It does not use
  your system proxy by itself. With Node.js 24 or newer you can set
  `NODE_USE_ENV_PROXY=1` together with `HTTPS_PROXY` so that Node sends the
  requests through your proxy. This project has not tested the skill from a
  network where Yahoo is blocked.
- **"rate_limited".** Yahoo is refusing requests for now. Wait a few minutes
  before trying again.
- **A section says "no data".** The brief says why. Fundamentals and news fail
  more often than prices; the technical sections still work.
- **A number looks wrong.** Run the script yourself (see above) and compare.
  If the script's output is right and the brief is not, the model misread it.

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
- **The writing is done by a language model.** It can misread or omit things,
  and how closely it follows the report format depends on the model.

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

The version number is in [package.json](package.json). Changes are listed in
the [commit history](https://github.com/oliver-zhao/stock-analysis-brief/commits/main).

## License

[MIT](LICENSE)
