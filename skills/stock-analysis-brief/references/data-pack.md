# Data pack reference

`scripts/stock.mjs` prints one JSON object. Any field can be `null` when the
source did not give it or there was too little history; `data_quality` says
why. Prices are in the trading currency (`resolved.currency`).

`schema_version` is the version of this layout, currently 1.

## `resolved`

| Field | Meaning |
|---|---|
| `input` | What was typed |
| `symbol` | The symbol looked up, e.g. `0700.HK` |
| `market` | `us`, `au`, `hk` or `cn` |
| `market_source` | How the market was decided: `option` (--market), `prefix` (`ASX:`), `suffix` (`.AX`), `digits` (numeric code), `default_us` (assumed) |
| `name` | Company name from the source |
| `exchange`, `currency`, `timezone` | Listing exchange, trading currency, exchange time zone |
| `instrument_type` | `EQUITY` for common stock; otherwise e.g. `ETF` |
| `last_bar_date` | Exchange-local date of the latest daily bar |
| `last_bar_in_progress` | True while that session is still open: price and volume are partial |
| `data_as_of` | Time of the latest quote (UTC) |

## `quote`

| Field | Meaning |
|---|---|
| `price` | Close of the latest bar (the current price if the session is open) |
| `previous_close`, `change_abs`, `change_pct` | Previous bar's close and the change from it |
| `open`, `high`, `low` | Latest bar. `open` is null if the source's value lies outside the day's range |
| `gap_pct` | Open against the previous close, percent; null without a usable open |
| `volume` | Latest bar's volume |
| `average_volume_10d`, `average_volume_30d` | Average of the 10 and 30 bars before the latest |
| `relative_volume` | `volume` divided by `average_volume_10d` |
| `high_52w`, `low_52w` | Highest high and lowest low of the last 365 days |
| `pct_from_high_52w`, `pct_from_low_52w` | Price against those, percent |
| `high_3m`, `low_3m` | Same over the last 91 days |
| `performance_pct` | Price change over `1m`, `3m`, `6m`, `1y` (30, 91, 182, 365 days), percent, excluding dividends |

## `indicators`

Latest value of each. See [indicators.md](indicators.md) for the definitions.

`ema20`, `ema50`, `ema200`, `rsi14`, `rsi14_weekly`, `macd`, `macd_signal`,
`macd_histogram`, `bollinger_upper`, `bollinger_middle`, `bollinger_lower`,
`adx14`, `plus_di`, `minus_di`, `atr14`, `atr_pct` (ATR as a percent of
price), `stochastic_k`, `stochastic_d`, `donchian_upper_20`,
`donchian_lower_20`, `ichimoku_conversion`, `ichimoku_base`, `cmf20`.

## `signals`

Categories derived from the indicators. Values and wording are in
[glossary.md](glossary.md); thresholds in [indicators.md](indicators.md).

`ema_trend`, `rsi_zone`, `macd_state`, `macd_recent_cross`
(`{ type, bars_ago }` or null), `trend_strength`, `trend_direction`,
`stochastic_zone`, `volume_signal`.

## `levels`

`supports` (at or below the price) and `resistances` (at or above), each
nearest first. Each entry: `level`, `sources` (what sits at that price; more
than one when several coincide), `distance_pct` from the current price.

## `technical_score`

| Field | Meaning |
|---|---|
| `score` | -1 (bearish) to 1 (bullish) |
| `label` | `bullish` (0.25 or above), `bearish` (-0.25 or below), otherwise `neutral` |
| `components` | The readings averaged, each -1 to 1: `ema_trend`, `macd`, `rsi`, `adx`, `stochastic`, `cmf` |
| `method` | `equal_weight_average` |

## `profile`

`sector`, `industry`, `country`, `employees`, `website`, `summary` (business
description, shortened to 600 characters). Null when fundamentals are
unavailable.

## `fundamentals`

Fields ending in `_pct` are percentages (12.5 means 12.5%). Totals such as
revenue are in `financial_currency`, which can differ from `currency`; when
it does, `data_quality.notes` says which ratios are affected. The source
presents revenue, EBITDA and cash-flow totals as trailing-twelve-month
figures. `market_cap` is the source's figure and need not equal the price
times `shares_outstanding` for companies with more than one share class or
listing.

The script checks a few things that cannot be true: `float_shares` above
`shares_outstanding`, an ownership percentage outside 0 to 100, and analyst
targets out of order. When one fails, `data_quality.notes` gains a line
starting `Inconsistent source data`. The values themselves are left as the
source gave them. These checks are not exhaustive: other contradictions are
still yours to notice.

| Group | Fields |
|---|---|
| top level | `currency`, `financial_currency`, `market_cap`, `enterprise_value` |
| `valuation` | `trailing_pe`, `forward_pe`, `peg_ratio`, `price_to_book`, `price_to_sales`, `ev_to_ebitda`, `ev_to_revenue`, `trailing_eps`, `forward_eps`, `book_value_per_share` |
| `profitability` | `gross_margin_pct`, `operating_margin_pct`, `profit_margin_pct`, `return_on_equity_pct`, `return_on_assets_pct` |
| `growth` | `revenue_growth_yoy_pct`, `earnings_growth_yoy_pct` (most recent quarter against the same quarter a year before) |
| `financial_health` | `total_revenue`, `ebitda`, `free_cash_flow`, `operating_cash_flow`, `total_cash`, `total_debt`, `debt_to_equity_pct`, `current_ratio`, `quick_ratio` |
| `dividend` | `rate` (per share, annual), `yield_pct`, `payout_ratio_pct`, `ex_dividend_date` |
| `ownership` | `shares_outstanding`, `float_shares`, `held_by_insiders_pct`, `held_by_institutions_pct`, `short_pct_of_float`, `beta` |
| `reporting` | `most_recent_quarter`, `last_fiscal_year_end` (dates) |

## `analyst`

Null when no analyst covers the stock.

| Field | Meaning |
|---|---|
| `analyst_count` | Number of analysts |
| `recommendation` | Consensus: `strong_buy`, `buy`, `hold`, `underperform`, `sell` |
| `recommendation_mean` | 1 (strong buy) to 5 (strong sell) |
| `target_mean`, `target_median`, `target_high`, `target_low` | Price targets; the source gives no dates for them |
| `target_mean_vs_price_pct`, `target_high_vs_price_pct`, `target_low_vs_price_pct` | Target against `quote.price`, percent |

## `news`

| Field | Meaning |
|---|---|
| `count` | Headlines returned (at most 10, newest first) |
| `count_last_72h` | How many are from the last 72 hours |
| `caveat` | Reminder that the feed mixes in market-wide and other-company headlines |
| `items[]` | `title`, `publisher` (site the link points to), `published_at` (UTC), `published_local` (exchange local time), `age_hours`, `url`, `summary` (may be null) |

## `data_quality`

| Field | Meaning |
|---|---|
| `source` | Where the data came from |
| `sections` | For each of `technical`, `fundamentals`, `news`, a `status`: `ok`, `empty`, `unavailable` (with `reason_code` and `reason`), `not_requested` |
| `price_adjustment` | How prices are adjusted |
| `bars`, `first_bar_date` | Daily bars used and where they start |
| `missing[]` | `{ field, reason }` for values that could not be computed |
| `notes[]` | Caveats in plain English; carry the relevant ones into the brief |
