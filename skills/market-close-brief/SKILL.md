---
name: market-close-brief
description: Write a structured market close brief for one stock market - benchmark and major indices, sector performance, top gainers, losers and most active stocks, cross-asset moves, headlines and the benchmark index's technical position. Use when the user asks how a stock market did or closed today, or asks for a market wrap, market close brief or daily market summary, in any language, for example "how did US stocks close", "ASX market wrap", "写个港股收盘简报", "A 股今天大盘如何". Covers the US, Australian (ASX), Hong Kong and mainland China (Shanghai and Shenzhen) markets, one market per brief. Not for analysing a single stock or company (that is stock-analysis-brief), screening or picking stocks, live intraday quotes, or trading instructions.
license: MIT
compatibility: Requires Node.js 18 or newer on PATH and internet access. No API key, no package installation.
metadata:
  openclaw:
    requires:
      bins: ["node"]
---

# Market close brief

Write a brief on how one stock market closed, from a data pack that a bundled
script fetches and computes. The script does the numbers; you do the reading
and the writing. Every figure in the brief comes from the data pack.

Paths in this file are relative to the directory this file is in.

## Steps

### 1. Identify the market

One market per brief. Work out which one the user means:

| The user says | Market code |
|---|---|
| US stocks, Wall Street, S&P 500, Nasdaq, Dow, 美股 | `us` |
| Australian shares, ASX, 澳股 | `au` |
| Hong Kong stocks, Hang Seng, 港股, 恒指 | `hk` |
| A-shares, Shanghai, Shenzhen, China stocks, A 股, 沪深, 大盘, 上证 | `cn` |

- If the user names no market and the wording does not settle it, ask which
  market before running anything. Do not guess.
- If the user asks for several of these markets, run the script once for each
  and write one brief per market.
- Other markets (Japan, Europe, India and so on) are not supported; say so
  instead of substituting another market.
- A request about one stock or one company is not for this skill.

### 2. Run the script

```
node scripts/market.mjs <us|au|hk|cn>
```

`scripts/market.mjs` is relative to this skill's folder (the one holding this
file), not to the current working directory. Run the command from that folder,
or give the script's full path.

It prints one JSON document, the data pack, to standard output. It makes eight
or nine web requests, never more than fifteen, and takes a few seconds. Run it
once per market; do not run it in a loop.

Options: `--no-news` and `--no-movers` skip a section; `--compact` prints the
JSON on one line.

If it fails it prints `error[<code>]: <reason>` to standard error and exits
non-zero:

| Exit | Meaning | What to do |
|---|---|---|
| 1 | Unexpected error inside the script | Tell the user and pass on the error text; this needs a fix to the skill. Do not retry |
| 2 | Bad input: no market, or one that is not us, au, hk or cn | Fix the market code, or tell the user the market is not supported |
| 3 | The data source no longer knows the market's benchmark index | Tell the user; this needs a fix to the skill |
| 4 | Network failure, rate limiting, or the data source refusing the request | Wait a minute and try once more, then tell the user |
| 5 | The data source returned fewer than two daily bars for the benchmark index | Tell the user the day's change cannot be measured right now |
| 6 | This Node.js is older than version 18 | Tell the user that this skill needs Node.js 18 or newer (https://nodejs.org) and stop. Do not retry |

If `node` is missing, tell the user the same thing and stop. Do not try to
reproduce the data some other way.

### 3. Check what you got

Before writing, read these parts of the data pack:

- `market.trading_date`: the day the brief covers. It is the date of the
  benchmark index's latest daily bar, which is not today's date when the
  market is closed for a weekend or holiday or has not opened yet. Always
  state it.
- `market.session_closed` has three values. `true`: the session has closed.
  `false`: it is still open; say at the top that this is not a closing brief
  yet and that the figures are as of `market.data_as_of`. `null`: the source
  did not say, so it is not known; say that at the top, do not write
  "closed", and give `market.data_as_of`. Treat anything other than `true` as
  not closed.
- `market.provisional_close`: if true, the session has only just closed or
  the latest quote is from before its end. Say at the top that the market has
  just closed and the figures may not be the final closing values.
- `market.generated_at`: when the script ran (UTC). Use it wherever the brief
  says when the data was fetched; do not use your own idea of today's date.
- `data_quality.sections`: each of `indices`, `sectors`, `cross_asset`,
  `movers` and `news` is `ok`, `empty`, `unavailable` or `not_requested`.
  Each mover list has its own `status` as well.
- `data_quality.missing`: what could not be given, with reasons. Market
  breadth is always there: the source has no count of advancing and declining
  stocks.
- `data_quality.notes`: caveats that must be carried into the brief, such as
  items dated differently from the trading date, cross-asset figures that
  are not readings at the market's close, sector figures that are fund
  proxies, or an index whose change is the source's own quote figure.

The full field list is in [references/data-pack.md](references/data-pack.md).

### 4. Write the brief

Follow [references/report-template.md](references/report-template.md): it
gives the section order, what each section draws on and what to do when the
data is missing. Open it before writing.

Give the whole brief in your reply. Do not save it to a file unless the user
asks for a file.

Write in the language the user is using. Names and enumerated values in the
data pack are English, such as `strong_bullish` or `Consumer Staples`; turn
them into natural wording, using
[references/glossary.md](references/glossary.md) for the English and Chinese
terms.

## Rules

These hold for every brief.

1. **Numbers come from the data pack only.** Do not fill a gap from memory,
   estimate a missing value, or quote a figure you recall from training. If a
   field is null or a section is unavailable, write "no data" (in the user's
   language) for it and give the reason from `data_quality`. Readings such as
   RSI, the moving averages and relative volume are given for the latest bar
   only: do not say such a reading is rising, falling, narrowing or widening.
   Changes over time may be described only where the data pack gives them
   (`change_pct`, `performance_pct`).
2. **Name what you are looking at.** The first lines state the market, the
   trading date, the benchmark index with its close and change, and whether
   the session has closed (closed, just closed and provisional, still open,
   or not known), so the user can catch a wrong market or a stale day.
3. **Tie news claims to headlines.** Every statement about news refers to a
   specific item in `news.items`. Do not give a reason for the day's move
   unless a headline states it; if no headline explains the move, say that
   the data does not say why. Many headlines in the feed are about single
   companies or other markets: use only the ones about this market. If
   `news.count_last_72h` is 0, say there is no recent news rather than
   presenting old headlines as current.
4. **Never invent what the data pack does not have.** No market breadth, no
   turnover in money terms, no fund or northbound flows, no valuations, no
   futures or after-hours indications, no index contributions by stock. The
   mover lists are filtered lists of a few stocks, not a measure of how many
   rose or fell; give `movers.filters` when you show them.
5. **State a lean, not an instruction.** The overall view is one of
   *bullish-leaning*, *neutral* or *bearish-leaning*, with a confidence of
   low, medium or high and the reasons. Do not tell the user to buy, sell or
   hold, do not give entry prices or stop-loss levels, and do not predict
   where an index will go or how the next session will open. If the user asks
   "should I buy?" or similar, say plainly at the top that this brief does
   not give buy or sell advice, then give the lean and the facts.
6. **Mark anything from outside the data pack.** If you add information from
   a web search or another tool, put it under its own heading and label it as
   not coming from this skill's data. Background from your general knowledge
   must be labelled as such and carry no figures presented as current.
7. **Report contradictions, do not paper over them.** If the benchmark rose
   while most sectors fell, or two indices carry different dates, say so
   instead of smoothing it into one story.
8. **Keep the caveats.** Give each cross-asset item with its own date and do
   not call a move from another day "today's". A cross-asset item whose
   `trades_past_close` is true or whose `bar_complete` is false is not a
   reading at this market's close: currencies, futures and crypto trade
   around the clock, so the figure runs past the close and, while the bar is
   open, changes with every fetch. Present such an item as a reading as of
   the time the data was fetched, never as a move "at the close" or "on the
   day", and keep it out of the overview's account of why stocks moved.
   Carry over the relevant `data_quality.notes`, say which sector figures are
   fund proxies and which index changes are the source's own quote figures,
   and end with the disclaimer and data source lines from the template.

## If the user wants only the data

If the user asks for the raw data rather than a brief, run the script and
return the JSON as it is, with a one-line note of the market and the trading
date.
