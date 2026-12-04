# Fetches daily bars from Yahoo Finance into data/<file>.json for stock.html.
# A ticker that fails keeps its previous JSON, so one bad fetch never blanks a chart.
import json, sys, time
import yfinance as yf  # handles Yahoo's cookie/crumb and browser impersonation; plain requests get 429 from CI IPs
from datetime import datetime, timezone, timedelta
from pathlib import Path

TICKERS = [  # (Yahoo symbol, file name, display name, shown symbol)
    ("^KS11", "KS11", "KOSPI", "KS11"),
    ("000660.KS", "000660_KS", "SK hynix", "000660.KS"),
    ("^IXIC", "IXIC", "Nasdaq Composite", "IXIC"),
    ("^GSPC", "GSPC", "S&P 500", "GSPC"),
    ("005930.KS", "005930_KS", "Samsung Electronics", "005930.KS"),
    ("KRW=X", "USDKRW", "USD/KRW", "KRW=X"),
]
OUT = Path(__file__).resolve().parent.parent / "data"
TZ = {"KST": "KST", "EST": "ET", "EDT": "ET"}

def get(sym):
    for attempt in range(3):
        try:
            t = yf.Ticker(sym)
            df = t.history(period="1y", interval="1d", auto_adjust=False)
            if df.empty: raise RuntimeError("empty history")
            return df, t.get_history_metadata()
        except Exception as e:
            print(f"  {sym} attempt {attempt + 1}: {e}", file=sys.stderr); time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"could not fetch {sym}")

def epoch(x):  # yfinance gives some metadata times as ints, others as Timestamps
    return int(x.timestamp()) if hasattr(x, "timestamp") else int(x)

def asof(meta, last_day):
    try:
        off = timedelta(seconds=int(meta["gmtoffset"])); tz = TZ.get(meta["timezone"], meta["timezone"])
        mt = epoch(meta["regularMarketTime"]); end = epoch(meta["currentTradingPeriod"]["regular"]["end"])
        t = datetime.fromtimestamp(mt, timezone.utc) + off
        day = f"{t.day} {t:%b}"
        if t.strftime("%Y-%m-%d") != last_day:  # Yahoo's daily bars can lag the quote; label the bar we draw
            raise ValueError(f"quote is {t:%Y-%m-%d}, last bar {last_day}")
        if mt >= end - 60 or t.date() < (datetime.now(timezone.utc) + off).date():
            return f"close {day} ({tz})"
        return f"{day} intraday, {t:%H:%M} {tz}"
    except Exception as e:
        print(f"  asof fallback: {e}", file=sys.stderr)
        d = datetime.strptime(last_day, "%Y-%m-%d")
        return f"close {d.day} {d:%b}"

failed = 0
for sym, fname, name, shown in TICKERS:
    try:
        df, meta = get(sym)
        bars = []
        for ts, row in df.iterrows():
            o, h, l, c, v = (row[k] for k in ("Open", "High", "Low", "Close", "Volume"))
            if any(x != x for x in (o, h, l, c)): continue  # NaN
            bars.append([ts.strftime("%Y-%m-%d"), round(float(o), 3), round(float(h), 3), round(float(l), 3), round(float(c), 3), int(v or 0)])
        if len(bars) < 61: raise RuntimeError(f"only {len(bars)} bars")
        doc = {"name": name, "symbol": shown, "currency": meta.get("currency") or "", "asof": asof(meta, bars[-1][0]),
               "source": "Yahoo Finance daily bars", "bars": bars}
        (OUT / f"{fname}.json").write_text(json.dumps(doc))
        print(f"{fname}: {len(bars)} bars, last {bars[-1][0]} close {bars[-1][4]}, {doc['asof']}")
    except Exception as e:
        failed += 1; print(f"{fname}: FAILED, keeping old data ({e})", file=sys.stderr)
sys.exit(1 if failed == len(TICKERS) else 0)
