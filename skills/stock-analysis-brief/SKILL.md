---
name: stock-analysis-brief
description: Analyse one listed stock and write a structured research brief covering fundamentals, valuation, technical indicators, support and resistance levels, analyst consensus and recent news. Use when the user asks to analyse, research, review or evaluate a specific stock, or asks about a specific stock's technicals, fundamentals, valuation or price levels. Covers US, Australian (ASX), Hong Kong and mainland China (Shanghai and Shenzhen) listings. Not for screening many stocks, portfolio management or placing orders.
license: MIT
compatibility: Requires Node.js 18 or newer on PATH and internet access. No API key, no package installation.
metadata:
  openclaw:
    requires:
      bins: ["node"]
---

# Stock analysis brief

Write a research brief on one stock from a data pack that a bundled script
fetches and computes. The script does the numbers; you do the reading and the
writing. Every figure in the brief comes from the data pack.

Paths in this file are relative to the directory this file is in.

## Steps

### 1. Identify the stock

Get the stock code and, if the user gave one, the market.

- Accepted as typed: `AAPL`, `BRK.B`, `NASDAQ:AAPL`, `BHP.AX`, `ASX:BHP`,
  `0700.HK`, `700`, `600519`, `600519.SS`, `000333.SZ`, `SSE:600519`.
- A bare alphabetic code is treated as a US listing. If the user means another
  market, pass `--market au` (or `us`, `hk`, `cn`).
- If the user gives only a company name, work out the code. If you are not
  sure of it, or more than one listing is plausible (for example a company
  listed in both Hong Kong and Shenzhen), ask the user before running
  anything. Do not guess. After the run, `resolved.name` must be the company
  the user meant.
- Supported: US, Australia, Hong Kong, Shanghai, Shenzhen. Beijing Stock
  Exchange and other markets are not supported; say so instead of substituting
  another listing.

### 2. Run the script

```
node scripts/stock.mjs <code> [--market us|au|hk|cn]
```

`scripts/stock.mjs` is relative to this skill's folder (the one holding this
file), not to the current working directory. Run the command from that folder,
or give the script's full path.

It prints one JSON document, the data pack, to standard output. It makes about
five web requests and takes a few seconds. Run it once per stock; do not run it
in a loop over many stocks.

Options: `--no-news` and `--no-fundamentals` skip a section; `--compact`
prints the JSON on one line.

If it fails it prints `error[<code>]: <reason>` to standard error and exits
non-zero:

| Exit | Meaning | What to do |
|---|---|---|
| 2 | Bad input or unsupported market | Fix the code or market, or tell the user it is not supported |
| 3 | No such symbol | Check the code and market with the user |
| 4 | Network failure or rate limiting | Wait a minute and try once more, then tell the user |
| 5 | Listed too recently (fewer than 60 daily bars) | Tell the user there is not enough history |

If `node` is missing or older than version 18, tell the user that this skill
needs Node.js 18 or newer (https://nodejs.org) and stop. Do not try to
reproduce the data some other way.

### 3. Check what you got

Before writing, read these parts of the data pack:

- `resolved`: is `name` the company the user meant? If `market_source` is
  `default_us` the market was assumed; if the name looks wrong, stop and ask.
- `data_quality.sections`: each of `fundamentals` and `news` is `ok`,
  `empty`, `unavailable` or `not_requested`.
- `data_quality.missing`: fields that could not be computed, with reasons.
- `data_quality.notes`: caveats that must be carried into the brief, such as a
  session still in progress or a reporting currency different from the
  trading currency.

The full field list is in [references/data-pack.md](references/data-pack.md).

### 4. Write the brief

Follow [references/report-template.md](references/report-template.md): it
gives the section order, what each section draws on and what to do when the
data is missing. Open it before writing.

Write in the language the user is using. Enumerated values in the data pack
are English identifiers such as `strong_bullish`; turn them into natural
wording, using [references/glossary.md](references/glossary.md) for the
English and Chinese terms.

How each indicator, signal and the technical score is calculated is in
[references/indicators.md](references/indicators.md). Read it when the user
asks how a number was derived, or when you need to explain the score.

## Rules

These hold for every brief.

1. **Numbers come from the data pack only.** Do not fill a gap from memory,
   estimate a missing value, or quote a figure you recall from training. If a
   field is null or a section is unavailable, write "no data" (in the user's
   language) for it and give the reason from `data_quality`. Most indicators
   are given for the latest bar only: do not say such a reading is rising,
   falling, narrowing or widening unless the data pack shows the change (for
   example `signals.macd_recent_cross` or `quote.performance_pct`).
2. **Name what you are looking at.** The first lines state the company name,
   exchange, currency and the date of the last price bar, so the user can
   catch a wrong stock.
3. **Tie news claims to headlines.** Every statement about news refers to a
   specific item in `news.items`. Headlines in the feed are often about the
   wider market or other companies: use only the ones that concern this
   company, and say so if none do. If `news.count_last_72h` is 0, say there is
   no recent news rather than presenting old headlines as current.
4. **Never invent third-party views.** Analyst ratings, target prices and
   coverage counts appear only if `analyst` is present, and are reported as
   the analysts' view, not yours. Do not write about institutional holdings,
   insider trades or fund flows beyond the fields in the data pack.
5. **State a lean, not an instruction.** The overall view is one of
   *bullish-leaning*, *neutral* or *bearish-leaning*, with a confidence of
   low, medium or high and the reasons. Do not tell the user to buy, sell or
   hold, do not give position sizes, entry prices or stop-loss levels, and do
   not predict a price. If the user asks "should I buy?" or similar, say
   plainly at the top that this brief does not give buy or sell advice, then
   give the lean and the facts that bear on their question.
6. **Mark anything from outside the data pack.** If you add information from
   a web search or another tool, put it under its own heading and label it as
   not coming from this skill's data. Industry averages and peer comparisons
   from your general knowledge must be labelled as such and carry no figures
   presented as current.
7. **Report contradictions, do not paper over them.** If two figures in the
   data pack cannot both be right, say so and do not build conclusions on
   either.
8. **Keep the caveats.** Carry over the relevant `data_quality.notes`, state
   that the technical score is this tool's own arithmetic and not a
   third-party rating, and end with the disclaimer and data source lines from
   the template.

## If the user wants only the data

If the user asks for the raw data rather than a brief, run the script and
return the JSON as it is, with a one-line note of the company name and the
last bar date.
