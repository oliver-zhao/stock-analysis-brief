# Data pack reference

`scripts/market.mjs` prints one JSON object. Any field can be `null` when the
source did not give it or there was too little history; `data_quality` says
why. Index levels and prices are in the market's currency unless an item says
otherwise.

`schema_version` is the version of this layout, currently 1.

## `market`

| Field | Meaning |
|---|---|
| `code` | `us`, `au`, `hk` or `cn` |
| `name` | The market's name in English |
| `timezone`, `currency` | Exchange time zone and trading currency |
| `benchmark` | Symbol of the benchmark index: the entry in `indices` with `is_benchmark` true |
| `trading_date` | The day the brief covers: exchange-local date of the benchmark's latest daily bar |
| `session_closed` | `true` once that session's scheduled end has passed; `false` while it is still open (every figure is then partial); `null` when the source gave no trading hours, so it is not known |
| `provisional_close` | `true` when the session has closed but the figures may not be the final closing values yet (see below); otherwise `false`; `null` when `session_closed` is `null` |
| `data_as_of` | Time of the benchmark's latest quote (UTC) |
| `generated_at` | When the script ran (UTC): the time the data was fetched |

The script decides `session_closed` from its own clock and the session hours
the source reports; the source's quote can lag behind. `provisional_close`
is true for two hours after the scheduled end: the source has been seen to
stamp an index's final value as late as 85 minutes after the scheduled end,
and what it shows until then may be a delayed quote. It is also true,
however much later, when the benchmark's latest quote is stamped more than
five minutes before the scheduled end. A final quote stamped a minute or two
before the end is normal for some markets and does not count. Each case adds
a line to `data_quality.notes`.

## `indices[]`

The market's main indices, benchmark first. An index that could not be
fetched is absent and listed in `data_quality.missing`.

| Field | Meaning |
|---|---|
| `symbol`, `name` | The source's symbol and the index's usual name |
| `source_name` | The name the source gives it |
| `is_benchmark` | True for one entry |
| `currency` | As the source gives it; null for some indices |
| `bars` | Daily bars the source returned (five years are asked for) |
| `last_bar_date` | Exchange-local date of its latest bar |
| `previous_bar_date` | Date of the bar before it, which the change is measured from; null with a single bar |
| `close`, `high`, `low` | Latest bar |
| `previous_close`, `change_abs`, `change_pct` | The bar before the latest, and the change from it |
| `change_basis` | `daily_bars`: computed from the last two daily closes. `source_quote`: the source returned a single bar, so `change_pct` is the source's own quote figure and `previous_close` and `change_abs` are null |
| `performance_pct` | Change over `5d` (five bars), `1m`, `3m`, `1y` (30, 91, 365 days), and `ytd` (since the last close of the previous calendar year), percent |
| `high_52w`, `low_52w` | Highest high and lowest low of the last 365 days |
| `pct_from_high_52w`, `pct_from_low_52w` | Close against those, percent |
| `ema20`, `ema50`, `ema200` | Exponential moving averages of the close, each seeded with a simple average |
| `vs_ema20_pct`, `vs_ema50_pct`, `vs_ema200_pct` | Close against each average, percent; positive means above |
| `ema_trend` | Category from the close and the three averages; values in [glossary.md](glossary.md) |
| `rsi14` | 14-day Relative Strength Index with Wilder smoothing, 0 to 100 |
| `rsi_zone` | Category of `rsi14` |
| `volume` | Latest bar's volume, in whatever unit the source uses for that index |
| `average_volume_20d` | Average of the 20 bars before the latest |
| `relative_volume` | `volume` divided by `average_volume_20d` |
| `volume_signal` | Category of `relative_volume` |

Volume is withheld (null, with the reason in `data_quality.missing`) when the
source gives none for an index, has not published the latest session's figure
yet, gives the latest figure on a different scale from the history (more
than 50 times the 20-day average or less than a fiftieth of it), or gives an
index exactly the same daily volumes as an index listed before it. The source
does not say what an index's volume counts, so give it without a unit.

The change is always from the previous bar the source has, which is normally
the previous session. Two notes in `data_quality.notes` say when it is not.
One names items whose two bars are further apart than the market's longest
ordinary closure: more than 4 calendar days for the US, 5 for Australia, 6
for Hong Kong, 11 for mainland China, and 4 for cross-asset items. These are
the longest gaps in ten years of each benchmark's history (long weekends,
Easter, Lunar New Year, the October holiday). The other names indices and
sectors whose `previous_bar_date` differs from the benchmark's, which means
the source lacks a day for one of them. A single missing day cannot be told
from a holiday by its length, so check `previous_bar_date` when a change
looks odd.

## `benchmark_levels`

Reference price levels around the benchmark's close.

| Field | Meaning |
|---|---|
| `symbol` | The benchmark's symbol |
| `supports` | Levels at or below the close, nearest first |
| `resistances` | Levels at or above the close, nearest first |

Each level: `level`, `sources` (what sits at that level; more than one when
several coincide) and `distance_pct` from the close. Sources are `ema20`,
`ema50`, `ema200`, `high_20d`, `low_20d`, `high_3m`, `low_3m`, `high_52w`,
`low_52w`.

## `sectors`

Null when the section is unavailable.

| Field | Meaning |
|---|---|
| `advancing`, `declining`, `unchanged` | How many sectors rose, fell or did not move on the trading date. These count sectors, not stocks |
| `items[]` | One entry per sector, sorted by `change_pct`, best first |

Each item:

| Field | Meaning |
|---|---|
| `symbol`, `name` | The source's symbol and the sector's name |
| `kind` | `index`: an official sector index. `etf_proxy`: an exchange-traded fund that tracks the sector, used because the source has no sector index |
| `last_bar_date` | Date of the latest close |
| `previous_bar_date` | Date of the close before it |
| `close`, `change_abs`, `change_pct` | Latest close and the change from the close before it |
| `performance_pct` | Change over `5d` (five bars) and `1m` (30 days), percent |
| `on_trading_date` | False when `last_bar_date` is not `market.trading_date`; such a sector is left out of the counts |

Coverage differs by market: eleven sector funds for the US, eleven S&P/ASX 200
sector indices for Australia, four Hang Seng sub-indices for Hong Kong, twelve
industry funds for mainland China.

## `movers`

Null when not requested. Otherwise `filters` and three lists: `gainers`,
`losers`, `actives` (highest volume).

`filters` says what was kept: `description` in words, `min_market_cap` and
`min_traded_value` (price times volume) in `currency`, and `kept_per_list`.
An entry is dropped when it is not a common stock, is listed on another venue
than the market's main exchange, repeats a code already seen in the list,
lacks a price, change, volume or market value, is quoted in another currency
than the market's (the minimums could not be applied to it), moved the wrong
way for its list, is below either minimum, or last traded before the newest
date in the list. For Hong Kong the renminbi counter of a stock (a
five-digit code starting with 8) counts as another listing, so a stock does
not appear under two codes.

Each list:

| Field | Meaning |
|---|---|
| `status` | `ok`, `empty` (nothing passed the filters) or `unavailable` (with `reason_code` and `reason`). `reason_code` is `not_offered` where the source has no such list for the market |
| `date` | Trading date of the entries kept |
| `fetched`, `passed_filters` | How many entries the source returned and how many passed |
| `dropped` | How many were dropped for each reason: `not_a_stock`, `other_listing`, `duplicate`, `incomplete`, `other_currency`, `wrong_direction`, `small_company`, `thin_trading`, `stale` |
| `items[]` | The first five that passed: `symbol`, `name`, `price`, `change_pct`, `volume`, `market_cap` |

The lists are the source's own rankings, cut down. They are not a count of
how many stocks rose or fell.

## `breadth`

Always null. The source has no count of advancing and declining stocks, and
`data_quality.missing` says so.

## `cross_asset`

Null when the section is unavailable.

| Field | Meaning |
|---|---|
| `selection` | The rule for which daily bar is used |
| `items[]` | `symbol`, `name`, `kind`, `last_bar_date`, `previous_bar_date`, `close`, `change_abs`, `change_pct`, `performance_pct` (`5d`, `1m`), `on_trading_date`, `trades_past_close`, `bar_complete` |

These instruments trade in other time zones. For each one the script takes
the latest daily bar that had been trading for at least four hours when the
market's session ended, so a bar that had only just opened is not reported as
the day's move. `last_bar_date` is that bar's own date and `on_trading_date`
says whether it equals `market.trading_date`. For an Asian or Australian
market the US items are normally dated the day before.

A bar's date does not say what moment its figure belongs to. Currencies, the
dollar index, futures and crypto have day-long bars, so the bar of the
trading date goes on trading for hours after the stock market has closed.
Two fields say so for each item:

| Field | Meaning |
|---|---|
| `trades_past_close` | True when the bar goes on trading more than 30 minutes after this market's session ended: `close` and `change_pct` then include trading after the market closed |
| `bar_complete` | False when the bar had not ended when the script ran (`market.generated_at`): `close` is then the latest price at that moment, and running the script again gives another figure |

An item with `trades_past_close` true or `bar_complete` false is not a
reading at this market's close, and `data_quality.notes` names every such
item. When both are as for a finished earlier session (`trades_past_close`
false, `bar_complete` true), the figure is that session's final close. The
30 minutes are there for the VIX, whose day ends a quarter of an hour after
US stocks stop. Bar lengths are the trading hours the source reports for
each instrument.

`kind` is one of `equity_index`, `volatility_index`, `yield`,
`currency_index`, `commodity_future`, `fx`, `crypto`. For a `yield` the close
is a yield in percent, so `change_abs` times 100 is the change in basis
points.

## `news`

Null when not requested or unavailable.

| Field | Meaning |
|---|---|
| `count` | Headlines returned (at most 10, newest first) |
| `count_last_72h` | How many are from the last 72 hours |
| `caveat` | Reminder that the feed is the benchmark index's and mixes in other subjects |
| `items[]` | `title`, `publisher` (site the link points to), `published_at` (UTC), `published_local` (exchange local time), `age_hours`, `url`, `summary` (may be null) |

## `data_quality`

| Field | Meaning |
|---|---|
| `source` | Where the data came from |
| `sections` | For each of `indices`, `sectors`, `cross_asset`, `movers`, `news`, a `status`: `ok`, `empty`, `unavailable` (with `reason_code` and `reason`), `not_requested` |
| `price_adjustment` | How prices are adjusted |
| `missing[]` | `{ field, reason }` for what could not be given |
| `notes[]` | Caveats in plain English; carry the relevant ones into the brief |
