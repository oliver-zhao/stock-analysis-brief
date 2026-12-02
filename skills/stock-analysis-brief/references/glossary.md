# Wording for data pack values

The data pack uses English identifiers. Write them as natural phrases in the
user's language. The tables give the intended meaning in English and Chinese;
for other languages translate the meaning, not the identifier.

## Overall view (your own conclusion)

| Use | English | 中文 |
|---|---|---|
| Positive lean | bullish-leaning | 偏多 |
| No clear lean | neutral | 中性 |
| Negative lean | bearish-leaning | 偏空 |
| Confidence | low / medium / high | 低 / 中 / 高 |

Do not use buy, sell, hold, 买入, 卖出 or 持有 for your own view.

## `technical_score.label`

| Value | English | 中文 |
|---|---|---|
| `bullish` | bullish-leaning | 偏多 |
| `neutral` | neutral | 中性 |
| `bearish` | bearish-leaning | 偏空 |

## `technical_score.components`

| Value | English | 中文 |
|---|---|---|
| `ema_trend` | moving-average trend | 均线趋势 |
| `macd` | MACD | MACD |
| `rsi` | RSI | RSI |
| `adx` | trend direction (ADX) | 趋势方向（ADX） |
| `stochastic` | stochastic | 随机指标 |
| `cmf` | money flow (CMF) | 资金流（CMF） |

## `signals.ema_trend`

| Value | English | 中文 |
|---|---|---|
| `strong_bullish` | strong uptrend: price above the 20-, 50- and 200-day averages, which are stacked in rising order | 强势多头排列 |
| `bullish` | above all three averages, but they are not in order | 站上三条均线，均线尚未顺排 |
| `neutral` | mixed: above some averages and below others | 均线交织，方向不明 |
| `bearish` | below all three averages, but they are not in order | 跌破三条均线，均线尚未顺排 |
| `strong_bearish` | strong downtrend: price below all three, stacked in falling order | 强势空头排列 |

## `signals.rsi_zone`

| Value | English | 中文 |
|---|---|---|
| `overbought` | overbought (70 or above) | 超买 |
| `strong` | strong (60 to 70) | 偏强 |
| `neutral` | neutral (40 to 60) | 中性 |
| `weak` | weak (30 to 40) | 偏弱 |
| `oversold` | oversold (below 30) | 超卖 |

## `signals.macd_state` and `signals.macd_recent_cross`

| Value | English | 中文 |
|---|---|---|
| `bullish` | MACD above its signal line | MACD 在信号线上方 |
| `bearish` | MACD below its signal line | MACD 在信号线下方 |
| `neutral` | MACD on its signal line | MACD 与信号线重合 |
| `bullish_cross` | crossed above the signal line (golden cross) | 金叉 |
| `bearish_cross` | crossed below the signal line (death cross) | 死叉 |

`bars_ago` is the number of trading days since the cross; 0 means the latest bar.

## `signals.trend_strength` and `signals.trend_direction`

| Value | English | 中文 |
|---|---|---|
| `strong` | strong trend (ADX 25 or above) | 趋势强 |
| `moderate` | moderate trend (ADX 20 to 25) | 趋势中等 |
| `weak` | weak or no trend (ADX below 20) | 趋势弱或震荡 |
| `up` | upward pressure dominates (+DI above -DI) | 多方占优 |
| `down` | downward pressure dominates (-DI above +DI) | 空方占优 |
| `flat` | balanced | 多空均衡 |

## `signals.stochastic_zone`

| Value | English | 中文 |
|---|---|---|
| `overbought` | overbought (%K 80 or above) | 超买 |
| `neutral` | neutral | 中性 |
| `oversold` | oversold (%K 20 or below) | 超卖 |

## `signals.volume_signal`

| Value | English | 中文 |
|---|---|---|
| `heavy` | heavy volume (at least twice the 10-day average) | 显著放量 |
| `elevated` | above-average volume (1.5 to 2 times) | 温和放量 |
| `normal` | normal volume | 量能正常 |
| `light` | light volume (below 0.8 times) | 缩量 |

## `analyst.recommendation` (third-party view, reported as given)

| Value | English | 中文 |
|---|---|---|
| `strong_buy` | strong buy | 强烈买入 |
| `buy` | buy | 买入 |
| `hold` | hold | 持有 |
| `underperform` | underperform | 跑输大盘 |
| `sell` | sell | 卖出 |

`recommendation_mean` is the average rating on a scale from 1 (strong buy) to
5 (strong sell) / 平均评级，1 为强烈买入、5 为强烈卖出。

Always attribute it: "analyst consensus is buy (38 analysts)" / "分析师共识评级为买入（38 位分析师）".
Any other value: quote it as given.

## `levels` sources

| Value | English | 中文 |
|---|---|---|
| `ema20`, `ema50`, `ema200` | 20-, 50-, 200-day exponential moving average | 20、50、200 日指数均线 |
| `bollinger_upper`, `bollinger_lower` | upper, lower Bollinger band | 布林带上轨、下轨 |
| `donchian_upper_20`, `donchian_lower_20` | 20-day high, 20-day low | 20 日最高、最低 |
| `high_3m`, `low_3m` | three-month high, low | 近三个月最高、最低 |
| `high_52w`, `low_52w` | 52-week high, low | 52 周最高、最低 |

## Section status in `data_quality.sections`

| Value | English | 中文 |
|---|---|---|
| `ok` | available | 已取得 |
| `empty` | the source has nothing for this stock | 数据源无内容 |
| `unavailable` | could not be fetched; give the `reason` | 未能取得（附原因） |
| `not_requested` | skipped on request | 按要求跳过 |

## Common terms

| English | 中文 |
|---|---|
| support / resistance | 支撑位 / 压力位 |
| market value | 市值 |
| trailing P/E / forward P/E | 市盈率（过去十二个月）/ 预期市盈率 |
| price to book / price to sales | 市净率 / 市销率 |
| gross / operating / net margin | 毛利率 / 营业利润率 / 净利率 |
| return on equity | 净资产收益率 |
| free cash flow | 自由现金流 |
| debt to equity | 负债权益比 |
| dividend yield / payout ratio | 股息率 / 派息率 |
| target price | 目标价 |
| relative volume | 量比 |
| no data | 暂无数据 |
