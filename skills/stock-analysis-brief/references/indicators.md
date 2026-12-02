# How the numbers are calculated

Everything in `indicators`, `signals`, `levels` and `technical_score` is
computed by `scripts/stock.mjs` from daily bars. Nothing is taken from a
third-party rating.

## Input

- Up to five years of daily bars: open, high, low, close, volume.
- Closes are adjusted for share splits and not for dividends, so averages
  shift slightly on ex-dividend dates.
- If the session is open, the latest bar is the day so far. The script flags
  this (`resolved.last_bar_in_progress`); volume-based readings are then low.
- At least 60 bars are required. An indicator that needs more history than
  is available comes out as null and is listed in `data_quality.missing`.

## Indicators

| Output | Definition |
|---|---|
| `ema20`, `ema50`, `ema200` | Exponential moving average of the close, smoothing 2/(n+1), started from the simple average of the first n closes |
| `rsi14` | Relative Strength Index over 14 bars with Wilder smoothing (average gain and loss smoothed by 1/14, started from a simple average) |
| `rsi14_weekly` | The same on weekly closes (last close of each Monday-to-Sunday week; the current week counts as it stands) |
| `macd`, `macd_signal`, `macd_histogram` | EMA12 minus EMA26; 9-bar EMA of that; their difference |
| `bollinger_middle`, `_upper`, `_lower` | 20-bar simple average of the close, plus and minus 2 standard deviations (population) |
| `atr14`, `atr_pct` | Average True Range over 14 bars with Wilder smoothing; and as a percent of the price |
| `adx14`, `plus_di`, `minus_di` | Wilder's Average Directional Index and directional indicators over 14 bars |
| `stochastic_k`, `stochastic_d` | Slow stochastic: position of the close in the 14-bar high-low range, averaged over 3 bars (%K), and its 3-bar average (%D) |
| `donchian_upper_20`, `donchian_lower_20` | Highest high and lowest low of the last 20 bars, including the latest |
| `ichimoku_conversion`, `ichimoku_base` | Midpoint of the high-low range over 9 and 26 bars |
| `cmf20` | Chaikin Money Flow over 20 bars, -1 to 1; positive means closes near the highs on volume |

Readings on charting sites can differ slightly because of different
adjustment, different history length, or an unfinished session.

## Signals

| Signal | Rule |
|---|---|
| `ema_trend` | `strong_bullish`: price > EMA20 > EMA50 > EMA200. `strong_bearish`: price < EMA20 < EMA50 < EMA200. Otherwise `bullish` if the price is above all three, `bearish` if below all three, else `neutral`. Null without EMA200. |
| `rsi_zone` | `overbought` at 70 or above, `strong` 60 to 70, `neutral` 40 to 60, `weak` 30 to 40, `oversold` below 30 |
| `macd_state` | `bullish` if MACD is above its signal line, `bearish` if below |
| `macd_recent_cross` | The latest change of sign of the histogram within the last 5 bars, with how many bars ago; null if none |
| `trend_strength` | From ADX: `strong` at 25 or above, `moderate` 20 to 25, `weak` below 20 |
| `trend_direction` | `up` if +DI is above -DI, `down` if below |
| `stochastic_zone` | `overbought` at %K 80 or above, `oversold` at 20 or below |
| `volume_signal` | From relative volume (latest volume over the average of the previous 10 bars): `heavy` at 2 or above, `elevated` 1.5 to 2, `normal` 0.8 to 1.5, `light` below 0.8 |

## Support and resistance levels

Candidates: EMA20, EMA50, EMA200, the Bollinger bands, the 20-bar high and
low, the three-month high and low, the 52-week high and low. Those at or
below the price are supports, those at or above are resistances, sorted
nearest first. Candidates at the same price (to two decimals) are merged and
keep all their sources.

They are mechanical reference levels, not predictions.

## Technical score

Six readings, each mapped to the range -1 to 1, then averaged with equal
weight. A reading that cannot be computed is left out of the average.

| Component | Mapping |
|---|---|
| `ema_trend` | strong_bullish 1, bullish 0.5, neutral 0, bearish -0.5, strong_bearish -1 |
| `macd` | 1 if the histogram is positive, -1 if negative, 0 if zero |
| `rsi` | (RSI - 50) / 20, limited to -1..1: RSI 70 or above gives 1, 30 or below gives -1 |
| `adx` | 0 if ADX is below 20; otherwise 1 if +DI is above -DI, -1 if below |
| `stochastic` | 0.5 if %K is above %D, -0.5 if below |
| `cmf` | CMF / 0.2, limited to -1..1 |

Label: `bullish` at 0.25 or above, `bearish` at -0.25 or below, otherwise
`neutral`.

The score summarises trend and momentum only. It knows nothing about
fundamentals, valuation or news, and a high RSI raises it even though the
same RSI may be flagged as overbought. Treat it as one input.
