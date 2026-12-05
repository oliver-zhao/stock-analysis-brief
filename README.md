# stock-analysis-brief

[![test](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml/badge.svg)](https://github.com/oliver-zhao/stock-analysis-brief/actions/workflows/test.yml)

English | [简体中文](README.zh-CN.md)

Two [Agent Skills](https://agentskills.io) that let an AI agent write briefs
from market data it fetches itself:

| Skill | What it writes |
|---|---|
| [`stock-analysis-brief`](skills/stock-analysis-brief) | A research brief on one listed stock: fundamentals, valuation, technical indicators, support and resistance levels, analyst consensus and recent news |
| [`market-close-brief`](skills/market-close-brief) | A close brief on one market: major indices, sectors, top movers, cross-asset moves, headlines and the benchmark index's technical position |

- **Four markets:** US, Australia (ASX), Hong Kong, and mainland China (Shanghai and Shenzhen).
- **Six agents:** Claude Code, Codex, OpenCode, OpenClaw, DeepSeek Harness and WorkBuddy; see [which have been tested](#which-of-these-have-been-tested) with each skill. Other agents that read Agent Skills should work too.
- **No dependencies:** one script per skill. It needs Node.js 18 or newer, no API key and no packages.
- **Real numbers:** the script fetches the data and computes the figures; the agent only reads and writes. Every figure in a brief comes from the script's output.
- **Not advice:** a brief gives a lean (bullish-leaning, neutral or bearish-leaning) with its reasons. It does not tell you to buy or sell. See the [disclaimer](DISCLAIMER.md).

## What a stock brief contains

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

## What a market close brief contains

A full brief has a header and eight sections. See a
[complete example](examples/sample-market-brief.md) written from made-up data.

| Section | What is in it |
|---|---|
| Header | Market, trading date, the benchmark index's close and change, so you can catch a wrong market or a stale day at once |
| 1. Overview | One paragraph on the session, and the overall lean with a confidence of low, medium or high |
| 2. Major indices | Close, change, performance over 5 days, 1 month, 3 months, the year to date and 1 year, distance from the 52-week high |
| 3. Sectors | How many sectors rose and fell, and each one's change on the day, over 5 days and over 1 month |
| 4. Movers | Top gainers, top losers and most active stocks, after filtering out small and thinly traded ones |
| 5. Cross-asset | Volatility, bond yield, dollar, currencies and commodities that matter to the market, each with its own date and marked when the figure is not a reading at the market's close |
| 6. News | Headlines about the market, with date, publisher and link |
| 7. Benchmark technicals | The benchmark against its 20-, 50- and 200-day averages, RSI(14), 52-week range, relative volume, nearest levels |
| 8. What to watch | A few levels and facts from the data. No forecasts |

The brief ends with the data source, the trading date and a disclaimer.
A section whose data could not be fetched says "no data" and why.

What each market is made of:

| Market | Indices | Sectors | Mover lists |
|---|---|---|---|
| US | S&P 500 (benchmark), Nasdaq Composite, Dow Jones Industrial Average, Russell 2000 | 11 sector funds, used as proxies | Gainers, losers, most active |
| Australia | S&P/ASX 200 (benchmark), All Ordinaries, Small Ordinaries | 11 S&P/ASX 200 sector indices | Gainers, losers, most active |
| Hong Kong | Hang Seng (benchmark), Hang Seng China Enterprises, Hang Seng TECH | 4 Hang Seng sub-indices | Gainers, losers, most active |
| Mainland China | SSE Composite (benchmark), Shenzhen Component, CSI 300, ChiNext, STAR 50 | 12 industry funds, used as proxies | Most active only |

It does not give market breadth (how many stocks rose and fell): the data
source has no such count, and the brief says so instead of guessing.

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

For a market close brief, name the market:

> How did US stocks close today?
>
> ASX market wrap, please.
>
> 写一份今天港股的收盘简报
>
> A 股今天大盘如何？

- One market per brief: US, Australia, Hong Kong or mainland China.
- It is a brief on a session that has closed. Asked while the market is still
  open, it says so and marks the figures as partial; it is not a live quote
  service. Asked within two hours of the close, it says the market has just
  closed and that the figures may not be the final closing values.
- If the agent does not pick the skill up by itself, name it: "use the
  market-close-brief skill".
- A question about one stock goes to `stock-analysis-brief`; a question about
  a whole market goes to `market-close-brief`.

Stock codes can be written the way you usually write them:

| Market | Examples |
|---|---|
| US | `AAPL`, `BRK.B`, `NASDAQ:AAPL` |
| Australia | `BHP.AX`, `ASX:BHP`, or `BHP` with the market named |
| Hong Kong | `700`, `0700.HK`, `HKEX:700` |
| Shanghai, Shenzhen | `600519`, `600519.SS`, `000333.SZ`, `SSE:600519` |

## Install

The skills are the folders [`skills/stock-analysis-brief`](skills/stock-analysis-brief)
and [`skills/market-close-brief`](skills/market-close-brief). Each stands on
its own, so you can install one or both. Every method below ends with those
folders where your agent looks for skills; the plugin installs for Claude
Code and Codex bring both.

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
openclaw skills install ./stock-analysis-brief/skills/market-close-brief
```

### OpenCode and DeepSeek Harness

Both read `~/.agents/skills`, as do Codex and OpenClaw. Copy the skill folders
there:

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
mkdir -p ~/.agents/skills
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.agents/skills/
cp -R stock-analysis-brief/skills/market-close-brief ~/.agents/skills/
```

OpenCode also reads `~/.config/opencode/skills`.

### WorkBuddy

WorkBuddy loads skills from `~/.workbuddy/skills`:

```
git clone https://github.com/oliver-zhao/stock-analysis-brief
cp -R stock-analysis-brief/skills/stock-analysis-brief ~/.workbuddy/skills/
cp -R stock-analysis-brief/skills/market-close-brief ~/.workbuddy/skills/
```

Check that the skills are switched on in WorkBuddy's skill list, and name the
skill when you ask. Without the name WorkBuddy may answer from its own
built-in stock analysis instead.

### Other agents

Copy the same folders to wherever your agent loads skills from; see its
documentation. Claude Code, for example, also reads `~/.claude/skills`.

### Windows

The plugin commands for Claude Code and Codex are the same. For the copy
installs, the PowerShell equivalent is:

```
New-Item -ItemType Directory -Force "$HOME\.agents\skills"
Copy-Item -Recurse stock-analysis-brief\skills\stock-analysis-brief "$HOME\.agents\skills\"
Copy-Item -Recurse stock-analysis-brief\skills\market-close-brief "$HOME\.agents\skills\"
```

The script's tests run on Windows in CI. Installing into an agent on Windows
has not been tried by this project.

### Updating and removing

| Agent | Update | Remove |
|---|---|---|
| Claude Code | `claude plugin marketplace update stock-analysis-brief`, then `claude plugin update stock-analysis-brief@stock-analysis-brief` | `claude plugin uninstall stock-analysis-brief@stock-analysis-brief` |
| Codex | `codex plugin marketplace upgrade`, then the `codex plugin add` command again | `codex plugin remove stock-analysis-brief@stock-analysis-brief` |
| OpenClaw | `git pull` in the cloned repository, then the install commands again with `--force` | Delete `~/.openclaw/workspace/skills/stock-analysis-brief` and `~/.openclaw/workspace/skills/market-close-brief` |
| Copy installs | `git pull` in the cloned repository, then copy the folders again | Delete the copied folders |

### Which of these have been tested

`stock-analysis-brief` was tested on 2 and 3 December 2026: Claude Code, Codex
and WorkBuddy on macOS; OpenCode, OpenClaw and DeepSeek Harness on Ubuntu 24.04.

| Agent | Status |
|---|---|
| Claude Code 2.1 | Installed from this repository as a plugin; the skill was picked up from a plain question and run end to end |
| Codex CLI 0.171 | Both install routes work; the skill was picked up from a plain question and run end to end |
| OpenCode 2.4 | Installed in `~/.agents/skills`; the skill was picked up from a plain question and run end to end |
| OpenClaw 2026.11 | Installed with the command above; the skill was picked up from a plain question and run end to end |
| DeepSeek Harness 0.2 | Installed in `~/.agents/skills`; the skill was picked up from a plain question and run end to end |
| WorkBuddy 5.11 | Copied into `~/.workbuddy/skills`; run end to end when the skill was named in the request. In one try without naming it, WorkBuddy used its own built-in analysis instead, so name the skill |

`market-close-brief` was tested on 4 December 2026 on Ubuntu 24.04 with
Claude Code 2.1, OpenCode 2.4 and OpenClaw 2026.11. In each, the skill was
picked up from a plain question and run end to end, and a question about one
stock still went to `stock-analysis-brief`. Between them the three covered
all four markets. It has not been tested with Codex, DeepSeek Harness or
WorkBuddy yet.

Reports of what works and what does not are welcome in the issues.

## How it works

```
you ──► agent ──► node scripts/stock.mjs <code> ──► JSON data pack ──► agent writes the brief
you ──► agent ──► node scripts/market.mjs <market> ──► JSON data pack ──► agent writes the brief
```

Each skill has one script, a single file you can read in one sitting:
[`stock.mjs`](skills/stock-analysis-brief/scripts/stock.mjs) and
[`market.mjs`](skills/market-close-brief/scripts/market.mjs). Neither imports
the other, so a skill still works when its folder is copied alone.

- `stock.mjs` contacts only `query1.finance.yahoo.com`, `query2.finance.yahoo.com`, `fc.yahoo.com` and `feeds.finance.yahoo.com`.
- `market.mjs` contacts only `query1.finance.yahoo.com`, `query2.finance.yahoo.com` and `feeds.finance.yahoo.com`.
- Both follow redirects, as `fetch` does by default, so the two lists above
  hold as long as Yahoo does not redirect a request to another host. None was
  seen in testing.
- One stock analysis normally makes 5 requests (price history 1, fundamentals 3,
  news 1). Failed steps are retried; the worst case is 11.
- One market brief normally makes 8 or 9 requests (index history 3 to 5,
  sectors and cross-asset 1, mover lists 1 to 3, news 1), at most 4 at a
  time. Failed steps are retried, and a run never makes more than 15.
- What they send is the stock code, or the symbols of the market's indices,
  sector series and stock lists. There is no account and no key, and nothing
  from your conversation goes into the requests.
- They read no environment variables, write no files and start no other
  programs.
- If a part cannot be fetched, the script still returns the rest and says
  what is missing and why. Only the price history of the stock, or of the
  market's benchmark index, is indispensable.

You can run them yourself:

```
node skills/stock-analysis-brief/scripts/stock.mjs BHP --market au
node skills/market-close-brief/scripts/market.mjs au
```

Options of `stock.mjs`: `--market us|au|hk|cn` names the market,
`--no-fundamentals` and `--no-news` skip a section, `--compact` prints the
JSON on one line, `--help` lists them. What the output contains is described
in [data-pack.md](skills/stock-analysis-brief/references/data-pack.md), and
how each indicator and the technical score is calculated in
[indicators.md](skills/stock-analysis-brief/references/indicators.md).

`market.mjs` takes one market, `us`, `au`, `hk` or `cn`. Options:
`--no-movers` and `--no-news` skip a section, `--compact` prints the JSON on
one line, `--help` lists them. Its output is described in
[data-pack.md](skills/market-close-brief/references/data-pack.md).

## If something goes wrong

- **The agent answers without using the skill.** Name it in your request:
  "use the stock-analysis-brief skill" or "use the market-close-brief skill". Check that the skill is installed and
  switched on, and start a new session after installing.
- **"node: command not found", or the agent says Node.js is missing.** Install
  Node.js 18 or newer and make sure `node --version` works in the same
  environment the agent runs commands in. On an older Node.js `market.mjs`
  stops with `error[runtime]` and exit code 6.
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

For market close briefs in particular:

- **No market breadth.** The source has no count of advancing and declining
  stocks. The brief counts sectors and shows filtered mover lists, and says
  that neither is breadth.
- **Some indices come with one daily bar.** For the CSI 300, ChiNext, STAR 50
  and Hang Seng TECH the source returns only the latest day. The brief gives
  their close and the source's own daily change, marked as such, and nothing
  else.
- **Sectors are uneven.** US and mainland China sectors are funds used as
  proxies; the twelve Chinese funds do not cover every industry. Hong Kong
  has four broad sub-indices only.
- **Mover lists are filtered, and thinner for mainland China.** Stocks below
  a market value and a traded value are left out; the thresholds are printed
  in the brief. For mainland China the source has only a most-active list.
- **Cross-asset items keep their own dates, and some are not closing
  figures.** For an Asian or Australian market the US figures are from the
  previous US session. Currencies, the dollar index, futures and bitcoin
  trade around the clock: their figure is the one at the time the data was
  fetched, it includes trading after the stock market closed, and it changes
  if you ask again later. The brief marks these and does not use them to
  explain the day. There is no iron ore price: the source's series was not
  reliable.
- **Just after a close the figures may not be final.** The script goes by the
  clock and the session hours the source reports; the source's own quote can
  lag. For two hours after the scheduled close the brief says so. How large
  the lag is in practice has not been measured.
- **Index volume is patchy.** Where the source gives none, has not published
  the day's figure yet, mixes units, or repeats another index's figures (it
  does for the Russell 2000), the brief leaves relative volume out and says
  why.
- **Headlines are those of the benchmark index's feed.** Many are about single
  companies or general investing; for Hong Kong they are in Chinese.

## Data source and terms

Data comes from Yahoo Finance and is fetched from your machine when you run the
skill. This project is not affiliated with or endorsed by Yahoo, and it
distributes code, not data. Yahoo's terms of service apply to your use; whether
your use complies with them is your responsibility. The skills are built for
looking at one stock or one market at a time: do not use them to collect data
in bulk or to redistribute data.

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
