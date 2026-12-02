# Report template

Write the brief as Markdown, in the user's language, with the sections below
in this order. Section titles are given in English and Chinese; use the
user's language.

Aim for a brief a person can read in a few minutes: short paragraphs, tables
for figures, no padding. If the user asks for a short answer or a single
aspect (for example "just the technicals"), write the header, the sections
they asked for, and the closing lines.

Field names like `quote.price` refer to the data pack; see
[data-pack.md](data-pack.md).

## Header (always)

One title line and one line of identification:

```
# <resolved.name> (<resolved.symbol>)
<resolved.exchange> · <resolved.currency> · price <quote.price> (<quote.change_pct>%) · data as of <resolved.last_bar_date>
```

中文：

```
# <resolved.name>（<resolved.symbol>）
<resolved.exchange> · <resolved.currency> · 现价 <quote.price>（<quote.change_pct>%）· 数据截至 <resolved.last_bar_date>
```

- Show the sign of the change: `+0.77%`, `-1.83%`.
- `resolved.name` is the source's name, usually in English. Keep it; you may
  add the company's name in the user's language beside it if you are sure of
  it.
- If the user asked whether to buy, sell or hold, answer that first in one or
  two sentences: this brief does not give buy or sell advice; here is the
  lean and what bears on the question.
- If `resolved.last_bar_in_progress` is true, say the session is still open
  and that today's price and volume are partial.
- If `resolved.market_source` is `default_us`, add that the code was assumed
  to be a US listing.
- If `resolved.instrument_type` is not `EQUITY`, say what it is (for example
  an ETF) and skip the sections that do not apply.

## 1. Overview · 概览

Three to five sentences: what the company does (`profile`), its size
(`fundamentals.market_cap`), where the price stands (`quote`: change, distance
from the 52-week high and low, one- to twelve-month performance), and your
overall view.

State the overall view as **bullish-leaning / neutral / bearish-leaning**
(偏多 / 中性 / 偏空) with **low / medium / high** confidence, and one
sentence on why. Weigh fundamentals, valuation, technicals and news together;
`technical_score` is one input, not the answer. Lower the confidence when
sections are missing or the evidence conflicts. For a neutral view, the
confidence is how sure you are that neither side has the upper hand: mixed
evidence with nothing decisive is neutral with low or medium confidence.

Numbers: give prices as they are; shorten large totals with their currency
(for example USD 58.8 bn, 人民币 3,620 亿元); one or two decimals for ratios
and percentages. Do not put a dollar sign in front of amounts (write 365.85 or
HKD 365.85, not HK$365.85): some chat interfaces render the text between two
dollar signs as a formula and garble the line.

## 2. Fundamentals · 基本面

From `fundamentals`: profitability, growth, financial_health, dividend. Give
the figures in a small table and say what they show: is the business
profitable, growing, carrying much debt, generating cash?

- Growth figures compare the most recent reported period
  (`reporting.most_recent_quarter`) with the same period a year earlier. For
  companies that report half-yearly that period is a half-year.
- The source presents revenue, EBITDA and cash-flow totals as
  trailing-twelve-month figures; cash and debt are as of the latest balance
  sheet.
- `ownership` (insider and institutional holdings, short interest, beta) is
  optional colour; mention it only when it is notable.
- If the reporting currency differs from the trading currency (see
  `data_quality.notes`), label the totals with the reporting currency.
- Section unavailable: write "no data" with the reason, and nothing else.

## 3. Valuation · 估值

From `fundamentals.valuation`: P/E (trailing and forward), PEG, price to
book, price to sales, EV/EBITDA. Say whether the valuation looks demanding or
modest relative to the growth and margins in section 2.

If `data_quality.notes` says the reporting currency differs from the trading
currency, do not draw conclusions from price to sales, EV/revenue or
EV/EBITDA: the note explains that they mix currencies. Say so and rely on the
other ratios.

You may compare with typical levels for the industry from general knowledge,
but label that as general knowledge, not data from this skill, and do not
present industry figures as current.

## 4. Technicals · 技术面

From `indicators` and `signals`:

- Trend: `ema_trend`, price against EMA20/50/200, `trend_strength` and
  `trend_direction` (ADX).
- Momentum: RSI (daily and weekly), MACD state and any `macd_recent_cross`,
  stochastic.
- Volatility: Bollinger band position, `atr_pct`.
- Volume: `relative_volume`, `volume_signal`, CMF. If
  `resolved.last_bar_in_progress` is true, today's volume is partial: say so
  and do not read `relative_volume` or `volume_signal` as light trading.
- Optional: the Ichimoku conversion and base lines as extra reference levels.

Give the readings, then what they add up to. Point out conflicts (for example
a strong uptrend with an overbought RSI) rather than smoothing them over.

## 5. Support and resistance · 支撑与压力

From `levels.supports` and `levels.resistances`, nearest first. List up to
three or four on each side with the price, the distance from the current
price, and what the level is (its `sources`, translated with the glossary).
A level with several sources is stronger; say so.

These are reference levels. Do not turn them into stop-loss or entry prices.
If one side is empty (the price is at a 52-week extreme), say that.

## 6. News · 消息面

From `news.items`. Pick the headlines that concern this company; summarise
what they say and why it matters, each with its date and publisher, and link
the `url`.

- Use `published_local` for dates (exchange local time).
- Ignore headlines about other companies or the general market, unless they
  bear directly on this stock.
- `news.count_last_72h` is 0, or no headline concerns the company: write
  "no relevant news in the last 72 hours" (近 72 小时暂无相关新闻). You may
  mention older items about this company as background, with their dates;
  leave out older items about other companies.
- Section unavailable or empty: write "no data" with the reason.

## 7. Analyst view · 分析师观点

From `analyst`: consensus rating, number of analysts, mean and median target,
high and low target, and the distance of the mean target from the current
price (`target_mean_vs_price_pct`).

Attribute it: this is what analysts say, not this brief's view. The targets
carry no date, so a large gap between the mean target and the price may mean
the targets are stale rather than that the stock is cheap; say that when the
gap is large. If
`data_quality.notes` says the currency of targets is not labelled, repeat
that. If `analyst` is null: write "no analyst coverage in the data".

## 8. Technical score · 技术评分

From `technical_score`: the score (-1 to 1), its label, and the components as
a small table. Add one line: this is this tool's own equal-weight average of
six indicator readings, not a third-party rating. If the label disagrees with
the trend reading in section 4, point that out and explain which components
drive it.

## 9. Trend view · 趋势判断

Your reading of the short term (days to weeks) and the medium term (weeks to
months), each as a lean with the evidence from sections 2 to 8. Say what
would change the view (for example a close below a named support level).
No price targets of your own.

## 10. Risks and opportunities · 风险与机会

Two short lists, each item tied to something in the data: a figure, a level,
a headline. No generic items that would fit any stock.

## 11. Summary · 总结

Three or four sentences restating the overall view and confidence, the main
reasons, and the main thing to watch. No instruction to buy, sell or hold.

## Closing lines (always)

Data notes, then the disclaimer:

```
Data: Yahoo Finance, fetched <today>; last price bar <resolved.last_bar_date><, session still in progress>.
Prices are split-adjusted and not dividend-adjusted. Indicators are computed by this tool.
<any data_quality.notes not already mentioned; sections that were unavailable and why>

This brief is generated from public market data for information only.
It is not investment advice and not a recommendation to buy or sell any security.
Data may be delayed, incomplete or wrong. Check important figures against official sources.
```

中文：

```
数据来源：Yahoo Finance，取数时间 <今天>；最后一根日线 <resolved.last_bar_date><，该交易日尚未收盘>。
价格为拆股调整、未做分红复权；技术指标由本工具自行计算。
<尚未提到的 data_quality.notes；未能取得的部分及原因>

本报告根据公开市场数据自动生成，仅供参考，不构成投资建议，也不构成买卖任何证券的推荐。
数据可能延迟、不完整或有误，重要数字请以官方披露为准。
```

## Information from outside the data pack

If you used a web search or another tool, add a section before the closing
lines titled "Additional information (not from this skill's data)" /
「补充信息（非本工具数据）」 with the source of each item. Keep it separate
from the sections above.
