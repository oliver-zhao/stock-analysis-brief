# Report template

Write the brief as Markdown, in the user's language, with the sections below
in this order. Section titles are given in English and Chinese; use the
user's language.

Aim for a brief a person can read in a few minutes: short paragraphs, tables
for figures, no padding. If the user asks for a short answer or a single
aspect (for example "just the sectors"), write the header, the sections they
asked for, and the closing lines.

Field names like `market.trading_date` refer to the data pack; see
[data-pack.md](data-pack.md). "The benchmark" is the entry of `indices` whose
`is_benchmark` is true.

Numbers: give index levels and prices as they are, with two decimals at most;
one or two decimals for percentages; show the sign of every change (`+0.44%`,
`-1.17%`). Shorten large totals with their currency (for example USD 15.4 bn,
人民币 310 亿元). Do not put a dollar sign in front of amounts (write 37.03 or
USD 37.03, not US$37.03): some chat interfaces render the text between two
dollar signs as a formula and garble the line.

## Header (always)

One title line and one line of identification:

```
# <market.name> market close · <market.trading_date>
<benchmark name> (<symbol>) closed at <close>, <change_pct>% (<change_abs> points) · <market.currency>
```

中文：

```
# <市场名>收盘简报 · <market.trading_date>
<基准指数名>（<代码>）收于 <close>，<change_pct>%（<change_abs> 点）· <market.currency>
```

- `market.session_closed` is `true`, `false` or `null`. Write "closed" only
  when it is `true`.
  - `false`: say the session is still open, that this is not a closing brief
    yet, and give the time of the data (`market.data_as_of`). Write "last at"
    (最新报) instead of "closed at".
  - `null`: the source did not say whether the session has closed. Say that
    it is not known (尚不能确认该交易日是否已收盘), write "last at" instead of
    "closed at", and give `market.data_as_of`.
- If `market.provisional_close` is true, add a line directly under the
  header: "The market has just closed; these figures may not be the final
  closing values." (刚收盘，数字可能还不是最终收盘值。) Add that the day's volume
  may not be out yet if `data_quality.missing` says so.
- If `market.trading_date` is not the date in `market.generated_at`, say
  which day the brief covers and when the data was fetched. Take the fetch
  time from `market.generated_at`, never from your own idea of today's date.
- If the user asked whether to buy or sell, answer that first in one or two
  sentences: this brief does not give buy or sell advice; here is the lean.

## 1. Overview · 概览

One paragraph: how the benchmark and the other indices closed, which sectors
led and lagged, and anything in the cross-asset or news sections that stands
out. Then the overall lean.

A cross-asset item whose `trades_past_close` is true or whose `bar_complete`
is false does not belong in this paragraph as part of the day's story: its
figure is not a reading at the close (see section 5). If you mention one
here at all, say it is a reading as of the time the data was fetched, and do
not offer it as a reason for the day's move in stocks.

State the lean as **bullish-leaning / neutral / bearish-leaning**
(偏多 / 中性 / 偏空) with **low / medium / high** confidence, and one
sentence on why. It describes where the market stands after this session: the
day's change, how many sectors took part, where the benchmark sits against
its moving averages and its 52-week range. It is not a forecast. One day's
move alone does not make a lean: a rise inside a clear downtrend is not
bullish-leaning. Lower the confidence when sections are missing or the
evidence conflicts.

## 2. Major indices · 主要指数

A table from `indices`, benchmark first: name, close, change in points and
percent, then `performance_pct` for 5 days, 1 month, 3 months, year to date
and 1 year, and the distance from the 52-week high.

- An entry whose `change_basis` is `source_quote` has only a close and a
  change: mark the change as the data source's own figure and write "no data"
  for the rest.
- An entry whose `last_bar_date` differs from `market.trading_date` is shown
  with its own date.
- Say in a sentence where the indices agree and where they part (large
  against small companies, for example), using only the figures in the table.

## 3. Sectors · 板块表现

From `sectors`: how many advanced and declined (`advancing`, `declining`,
`unchanged`), then the items in the order given, each with the day's change
and the 5-day and 1-month change. For a long list a table of all of them is
fine; in prose name the top and bottom two or three.

- These count sectors, not stocks. Do not call it market breadth.
- If the items' `kind` is `etf_proxy`, say that the figures are those of
  sector funds used as proxies. If `data_quality.notes` says the sector
  coverage is partial or coarse, repeat that.
- Translate sector names with [glossary.md](glossary.md).
- Section unavailable: write "no data" with the reason, and nothing else.

## 4. Movers · 个股异动

From `movers`: three short tables, gainers, losers and most active, each with
code, name, price, change and volume. Market value may be added.

- State the filter in one line from `movers.filters` (minimum market value
  and traded value), so the reader knows small and thinly traded stocks were
  left out.
- Company names are the source's, usually in English; keep them, and add a
  name in the user's language only if you are sure of it.
- A list that is `unavailable` or `empty`: say so with its reason. For
  mainland China the source offers no gainers or losers list.
- Do not explain why a stock moved unless a headline in `news.items` says
  why.
- Section not requested or unavailable: write "no data" with the reason.

## 5. Cross-asset · 跨资产

From `cross_asset.items`: a table with name, level, change, **the date of
each item** (`last_bar_date`) and what moment the figure belongs to.

- Items whose `on_trading_date` is false moved on a different day from the
  market: put the date beside them and do not call the move "today's". For an
  Asian or Australian market, the US items are the previous US session.
- Items whose `trades_past_close` is true or whose `bar_complete` is false
  are not readings at this market's close, even when their date is the
  trading date. Currencies, the dollar index, futures and crypto trade around
  the clock, so their daily bar runs on after the stock market has closed.
  For each such item:
  - mark it in the table as "as of the fetch" (截至取数时) and give the fetch
    time once, from `market.generated_at`;
  - do not write "at the close", "closed at", "on the day", "today" (收盘时、
    收于、当日、今日) for it. Write that it stood at the level, and was up or
    down by the change from its previous daily bar, when the data was
    fetched;
  - if `bar_complete` is false, say the bar was still trading and the figure
    will differ if the data is fetched again; if it is true, say the figure
    includes trading after this market closed.
- Items with `trades_past_close` false and `bar_complete` true are final
  figures of a finished session and need no such mark.
- For an item of kind `yield`, give the level in percent and the change in
  basis points (`change_abs` times 100), not as a percentage change.
- You may say which moves sit alongside the market's day (for example a
  higher volatility index on a down day). Do not claim that one caused the
  other, and do not do even that with an item that is not a reading at the
  close.

## 6. News · 消息面

From `news.items`. Pick the headlines about this market or about what moved
it; summarise what they say, each with its date and publisher, and link the
`url`.

- Use `published_local` for dates (exchange local time).
- Leave out headlines about single companies with no bearing on the market,
  about other markets, and general investing articles.
- `news.count_last_72h` is 0, or no headline concerns the market: write
  "no relevant news in the last 72 hours" (近 72 小时暂无相关新闻).
- Section unavailable or empty: write "no data" with the reason.

## 7. Benchmark technicals · 基准指数技术面

For the benchmark only, from its entry in `indices` and from
`benchmark_levels`:

- Trend: `ema_trend`, and the close against EMA20, EMA50 and EMA200 with the
  distances (`vs_ema20_pct` and so on).
- Momentum: `rsi14` and `rsi_zone`.
- Position: distance from the 52-week high and low.
- Volume: `relative_volume` and `volume_signal`, if given. If the pack
  withheld it, say why in a few words. Do not put a unit such as shares on an
  index's `volume`: the source does not say what it counts.
- Levels: up to three or four on each side from `benchmark_levels`, nearest
  first, with the distance and what each one is. A level with several sources
  is stronger; say so.

These are single readings as of the trading date. Do not describe them as
rising or falling.

## 8. What to watch · 接下来留意什么

Three to five items, each a fact or a level from the data pack: the nearest
support and resistance, a moving average the close is near, a sector or
cross-asset move that stood out, an index that parted from the others.
Say what each level is. No forecasts, no "likely to", no events that are not
in the data pack. A cross-asset item that is not a reading at the close
(section 5) keeps its "as of the fetch" wording here too.

## Closing lines (always)

Data notes, then the disclaimer:

```
Data: Yahoo Finance, fetched <market.generated_at, as a date and time in UTC>; trading date <market.trading_date><, session still in progress | , just closed: figures may not be final | , not known whether the session has closed>.
Index figures are computed by this tool from daily closes. Market breadth (advancing and declining stocks) is not available from this source.
<any data_quality.notes not already mentioned; sections that were unavailable and why>

This brief is generated from public market data for information only.
It is not investment advice and not a recommendation to buy or sell any security.
Data may be delayed, incomplete or wrong. Check important figures against official sources.
```

中文：

```
数据来源：Yahoo Finance，取数时间 <market.generated_at，写成 UTC 的日期和时间>；交易日 <market.trading_date><，该交易日尚未收盘 | ，刚收盘，数字可能还不是最终收盘值 | ，尚不能确认该交易日是否已收盘>。
指数相关数字由本工具根据日线收盘价自行计算。该数据源不提供市场宽度（上涨、下跌家数）。
<尚未提到的 data_quality.notes；未能取得的部分及原因>

本报告根据公开市场数据自动生成，仅供参考，不构成投资建议，也不构成买卖任何证券的推荐。
数据可能延迟、不完整或有误，重要数字请以官方披露为准。
```

`breadth` in the data pack is always null; the second line above is how the
brief says so. The fetch time is `market.generated_at` (for example
2025-04-19 00:30 UTC); the data pack is the only source for it.

## Information from outside the data pack

If you used a web search or another tool, add a section before the closing
lines titled "Additional information (not from this skill's data)" /
「补充信息（非本工具数据）」 with the source of each item. Keep it separate
from the sections above.
