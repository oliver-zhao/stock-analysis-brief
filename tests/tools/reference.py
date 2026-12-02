"""Independent reference values for the indicator tests.

Reads tests/fixtures/synthetic-chart.json and writes
tests/fixtures/synthetic-reference.json, computing every indicator with pandas
(rolling / ewm) instead of the hand-written loops in stock.mjs. The unit tests
compare the two.

This is a development-only tool. It needs pandas and numpy; the skill itself
needs neither.

    python tests/tools/reference.py
"""
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"


def seeded_ewm(series: pd.Series, n: int, alpha: float) -> pd.Series:
    """Exponential average whose first value is the simple mean of the first n
    numbers (the series may start with NaN)."""
    out = pd.Series(np.nan, index=series.index)
    first = series.first_valid_index()
    if first is None:
        return out
    start = series.index.get_loc(first)
    if len(series) - start < n:
        return out
    window = series.iloc[start + n - 1:].copy()
    window.iloc[0] = series.iloc[start:start + n].mean()
    out.iloc[start + n - 1:] = window.ewm(alpha=alpha, adjust=False).mean().to_numpy()
    return out


def ema(series, n):
    return seeded_ewm(series, n, 2 / (n + 1))


def rma(series, n):
    return seeded_ewm(series, n, 1 / n)


def rsi(close, n=14):
    delta = close.diff()
    avg_gain = rma(delta.clip(lower=0), n)
    avg_loss = rma((-delta).clip(lower=0), n)
    out = 100 - 100 / (1 + avg_gain / avg_loss)
    out[(avg_loss == 0) & (avg_gain > 0)] = 100
    out[(avg_loss == 0) & (avg_gain == 0)] = 50
    return out


def main():
    chart = json.loads((FIXTURES / "synthetic-chart.json").read_text())["chart"]["result"][0]
    quote = chart["indicators"]["quote"][0]
    o, h, l, c, v = (pd.Series(quote[k], dtype="float64") for k in ("open", "high", "low", "close", "volume"))
    dates = pd.to_datetime(pd.Series(chart["timestamp"]), unit="s")

    ref = {}
    ref["sma20"] = c.rolling(20).mean()
    for n in (20, 50, 200):
        ref[f"ema{n}"] = ema(c, n)
    ref["rsi14"] = rsi(c)

    macd_line = ema(c, 12) - ema(c, 26)
    macd_signal = ema(macd_line, 9)
    ref["macd"], ref["macd_signal"], ref["macd_histogram"] = macd_line, macd_signal, macd_line - macd_signal

    mid, sd = c.rolling(20).mean(), c.rolling(20).std(ddof=0)
    ref["bollinger_upper"], ref["bollinger_lower"] = mid + 2 * sd, mid - 2 * sd

    tr = pd.concat([h - l, (h - c.shift()).abs(), (l - c.shift()).abs()], axis=1).max(axis=1)
    ref["atr14"] = rma(tr, 14)

    up, down = h.diff(), -l.diff()
    plus_dm = pd.Series(np.where((up > down) & (up > 0), up, 0.0))
    minus_dm = pd.Series(np.where((down > up) & (down > 0), down, 0.0))
    plus_dm.iloc[0] = minus_dm.iloc[0] = np.nan
    tr_adx = tr.copy()
    tr_adx.iloc[0] = np.nan
    tr_s = rma(tr_adx, 14)
    plus_di, minus_di = 100 * rma(plus_dm, 14) / tr_s, 100 * rma(minus_dm, 14) / tr_s
    dx = 100 * (plus_di - minus_di).abs() / (plus_di + minus_di)
    ref["plus_di"], ref["minus_di"], ref["adx14"] = plus_di, minus_di, rma(dx, 14)

    hh, ll = h.rolling(14).max(), l.rolling(14).min()
    raw = (100 * (c - ll) / (hh - ll)).where(hh != ll, 50.0).where(hh.notna())
    k = raw.rolling(3).mean()
    ref["stochastic_k"], ref["stochastic_d"] = k, k.rolling(3).mean()

    ref["donchian_upper_20"], ref["donchian_lower_20"] = h.rolling(20).max(), l.rolling(20).min()
    ref["ichimoku_conversion"] = (h.rolling(9).max() + l.rolling(9).min()) / 2
    ref["ichimoku_base"] = (h.rolling(26).max() + l.rolling(26).min()) / 2

    multiplier = (((c - l) - (h - c)) / (h - l)).fillna(0.0)
    ref["cmf20"] = (multiplier * v).rolling(20).sum() / v.rolling(20).sum()

    weekly = c.groupby(dates.dt.to_period("W-SUN")).last().reset_index(drop=True)
    ref["weekly_close"] = weekly
    ref["rsi14_weekly"] = rsi(weekly)

    def clean(series):
        return [None if (x is None or math.isnan(x)) else float(x) for x in series.tolist()]

    out = {name: clean(series) for name, series in ref.items()}
    (FIXTURES / "synthetic-reference.json").write_text(json.dumps(out) + "\n")
    print(f"wrote {len(out)} series x {len(c)} bars")


if __name__ == "__main__":
    main()
