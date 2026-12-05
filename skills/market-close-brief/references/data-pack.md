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
| `session_closed` | False while that session is still open: every figure is then partial |
| `data_as_of` | Time of the benchmark's latest quote (UTC) |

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
than the market's main exchange, lacks a price, change, volume or market
value, moved the wrong way for its list, is below either minimum, or last
traded before the newest date in the list.

Each list:

| Field | Meaning |
|---|---|
| `status` | `ok`, `empty` (nothing passed the filters) or `unavailable` (with `reason_code` and `reason`). `reason_code` is `not_offered` where the source has no such list for the market |
| `date` | Trading date of the entries kept |
| `fetched`, `passed_filters` | How many entries the source returned and how many passed |
| `dropped` | How many were dropped for each reason: `not_a_stock`, `other_listing`, `incomplete`, `wrong_direction`, `small_company`, `thin_trading`, `stale` |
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
| `items[]` | `symbol`, `name`, `kind`, `last_bar_date`, `close`, `change_abs`, `change_pct`, `performance_pct` (`5d`, `1m`), `on_trading_date` |

These instruments trade in other time zones. For each one the script takes
the latest daily bar that had been trading for at least four hours when the
market's session ended, so a bar that had only just opened is not reported as
the day's move. `last_bar_date` is that bar's own date and `on_trading_date`
says whether it equals `market.trading_date`. For an Asian or Australian
market the US items are normally dated the day before.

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
