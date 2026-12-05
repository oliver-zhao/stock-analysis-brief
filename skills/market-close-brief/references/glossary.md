# Wording for data pack values

The data pack uses English names and identifiers. Write them as natural
phrases in the user's language. The tables give the intended meaning in
English and Chinese; for other languages translate the meaning, not the
identifier.

## Overall lean (your own conclusion)

| Use | English | 中文 |
|---|---|---|
| Positive lean | bullish-leaning | 偏多 |
| No clear lean | neutral | 中性 |
| Negative lean | bearish-leaning | 偏空 |
| Confidence | low / medium / high | 低 / 中 / 高 |

Do not use buy, sell, hold, 买入, 卖出 or 持有 for your own view.

## Markets

| `market.code` | `market.name` | 中文 |
|---|---|---|
| `us` | United States | 美股 |
| `au` | Australia | 澳股 |
| `hk` | Hong Kong | 港股 |
| `cn` | Mainland China (Shanghai and Shenzhen) | A 股（沪深） |

## Indices

| `name` | 中文 |
|---|---|
| S&P 500 | 标普 500 指数 |
| Nasdaq Composite | 纳斯达克综合指数 |
| Dow Jones Industrial Average | 道琼斯工业平均指数 |
| Russell 2000 | 罗素 2000 指数 |
| S&P/ASX 200 | 标普/澳证 200 指数 |
| All Ordinaries | 澳大利亚普通股指数 |
| S&P/ASX Small Ordinaries | 标普/澳证小型股指数 |
| Hang Seng Index | 恒生指数 |
| Hang Seng China Enterprises Index | 恒生中国企业指数（国企指数） |
| Hang Seng TECH Index | 恒生科技指数 |
| SSE Composite Index | 上证综合指数（上证指数） |
| Shenzhen Component Index | 深证成份指数（深证成指） |
| CSI 300 Index | 沪深 300 指数 |
| ChiNext Index | 创业板指数 |
| STAR 50 Index | 科创 50 指数 |

## Sectors

| `name` | 中文 |
|---|---|
| Technology | 科技 |
| Information Technology | 信息技术 |
| Financials | 金融 |
| Finance | 金融 |
| Energy | 能源 |
| Health Care | 医疗保健 |
| Consumer Discretionary | 可选消费 |
| Consumer Staples | 必需消费 |
| Consumer staples | 必需消费 |
| Industrials | 工业 |
| Materials | 原材料 |
| Utilities | 公用事业 |
| Real Estate | 房地产 |
| Real estate | 房地产 |
| Properties | 地产 |
| A-REIT | 澳大利亚房地产信托（A-REIT） |
| Communication Services | 通信服务 |
| Commerce and Industry | 工商业 |
| Securities brokers | 证券 |
| Banks | 银行 |
| Semiconductors | 半导体 |
| Medical | 医疗 |
| Liquor | 酒 |
| New-energy vehicles | 新能源车 |
| Photovoltaics | 光伏 |
| Non-ferrous metals | 有色金属 |
| Coal | 煤炭 |
| Defence | 军工 |

`sectors.items[].kind`:

| Value | English | 中文 |
|---|---|---|
| `index` | official sector index | 官方行业指数 |
| `etf_proxy` | sector fund used as a proxy | 行业 ETF（作为代理） |

## Cross-asset items

| `name` | 中文 |
|---|---|
| S&P 500 | 标普 500 指数 |
| CBOE Volatility Index (VIX) | VIX 波动率指数 |
| US 10-year Treasury yield | 美国 10 年期国债收益率 |
| US Dollar Index | 美元指数 |
| WTI crude oil, front-month future | WTI 原油期货（近月） |
| Gold, front-month future | 黄金期货（近月） |
| Copper, front-month future | 铜期货（近月） |
| AUD/USD | 澳元兑美元 |
| USD/CNY | 美元兑人民币 |
| USD/HKD | 美元兑港元 |
| Bitcoin in US dollars | 比特币（美元） |

`cross_asset.items[].kind`:

| Value | English | 中文 |
|---|---|---|
| `equity_index` | stock index | 股指 |
| `volatility_index` | volatility index | 波动率指数 |
| `yield` | bond yield, in percent | 债券收益率（百分比） |
| `currency_index` | currency index | 货币指数 |
| `commodity_future` | commodity future | 商品期货 |
| `fx` | exchange rate | 汇率 |
| `crypto` | cryptocurrency | 加密货币 |

## `indices[].change_basis`

| Value | English | 中文 |
|---|---|---|
| `daily_bars` | computed from the last two daily closes | 由最后两根日线的收盘价算出 |
| `source_quote` | the data source's own quote figure, not computed here | 数据源报价自带的涨跌幅，非本工具计算 |

## `indices[].ema_trend`

| Value | English | 中文 |
|---|---|---|
| `strong_bullish` | strong uptrend: close above the 20-, 50- and 200-day averages, which are stacked in rising order | 强势多头排列 |
| `bullish` | above all three averages, but they are not in order | 站上三条均线，均线尚未顺排 |
| `neutral` | mixed: above some averages and below others | 均线交织，方向不明 |
| `bearish` | below all three averages, but they are not in order | 跌破三条均线，均线尚未顺排 |
| `strong_bearish` | strong downtrend: close below all three, stacked in falling order | 强势空头排列 |

## `indices[].rsi_zone`

| Value | English | 中文 |
|---|---|---|
| `overbought` | overbought (70 or above) | 超买 |
| `strong` | strong (60 to 70) | 偏强 |
| `neutral` | neutral (40 to 60) | 中性 |
| `weak` | weak (30 to 40) | 偏弱 |
| `oversold` | oversold (below 30) | 超卖 |

## `indices[].volume_signal`

| Value | English | 中文 |
|---|---|---|
| `heavy` | heavy volume (2 times the 20-day average or more) | 明显放量 |
| `elevated` | above-average volume (1.5 to 2 times) | 放量 |
| `normal` | normal volume (0.8 to 1.5 times) | 量能正常 |
| `light` | light volume (below 0.8 times) | 缩量 |

## `benchmark_levels` sources

| Value | English | 中文 |
|---|---|---|
| `ema20` | 20-day EMA | 20 日均线（EMA） |
| `ema50` | 50-day EMA | 50 日均线（EMA） |
| `ema200` | 200-day EMA | 200 日均线（EMA） |
| `high_20d` | 20-day high | 20 日高点 |
| `low_20d` | 20-day low | 20 日低点 |
| `high_3m` | 3-month high | 3 个月高点 |
| `low_3m` | 3-month low | 3 个月低点 |
| `high_52w` | 52-week high | 52 周高点 |
| `low_52w` | 52-week low | 52 周低点 |

Levels below the close are supports (支撑), levels above it resistances (压力).

## Movers

| Value | English | 中文 |
|---|---|---|
| `gainers` | top gainers | 涨幅榜 |
| `losers` | top losers | 跌幅榜 |
| `actives` | most active by volume | 成交活跃榜（按成交量） |

`movers.<list>.dropped`:

| Value | English | 中文 |
|---|---|---|
| `not_a_stock` | not a common stock (a fund, for example) | 不是普通股（例如基金） |
| `other_listing` | listed on another venue or market, or a second counter of the same stock (a Hong Kong renminbi counter) | 其他交易场所或市场的挂牌，或同一只股票的另一个柜台（港股人民币柜台） |
| `incomplete` | price, change, volume or market value missing | 缺少价格、涨跌幅、成交量或市值 |
| `wrong_direction` | moved the wrong way for the list | 涨跌方向与榜单不符 |
| `small_company` | market value below the minimum | 市值低于门槛 |
| `thin_trading` | traded value below the minimum | 成交额低于门槛 |
| `duplicate` | the same code appeared earlier in the list | 同一代码在榜单中重复出现 |
| `other_currency` | quoted in another currency than the market's | 报价币种与本市场货币不同 |
| `stale` | last traded on an earlier day | 最后成交日早于榜单日期 |

## Section status

| Value | English | 中文 |
|---|---|---|
| `ok` | data present | 有数据 |
| `empty` | fetched, nothing to show | 已取到，但没有可用内容 |
| `unavailable` | could not be fetched; say why | 未能取得，说明原因 |
| `not_requested` | skipped on request | 按要求未取 |
| `not_offered` | the data source has no such list for this market | 数据源没有该市场的这个榜单 |

## Other terms

| English | 中文 |
|---|---|
| market close brief, market wrap | 收盘简报 |
| trading date | 交易日 |
| benchmark index | 基准指数 |
| close | 收盘 |
| points | 点 |
| year to date | 年初至今 |
| advancing / declining sectors | 上涨 / 下跌板块 |
| basis points | 基点 |
| last at (session still open, or not known to have closed) | 最新报 |
| just closed; figures may not be the final closing values | 刚收盘，数字可能还不是最终收盘值 |
| not known whether the session has closed | 尚不能确认该交易日是否已收盘 |
| as of the fetch (a figure that is not a reading at the close) | 截至取数时 |
| still trading when the data was fetched | 取数时仍在交易 |
| includes trading after this market closed | 含本市场收盘后的交易 |
| fetched (time the data was fetched) | 取数时间 |
| no data | 无数据 |
