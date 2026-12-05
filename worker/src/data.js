// Market data: live from Yahoo Finance's chart API, falling back to the JSON the chart
// workflow commits to the repo (data/<id>.json, refreshed every 30 min on weekdays).

export const TICKERS = [
  { id: "KS11", yahoo: "^KS11", name: "KOSPI", symbol: "KS11", dp: 2, cur: "KRW" },
  { id: "000660_KS", yahoo: "000660.KS", name: "SK hynix", symbol: "000660.KS", dp: 0, cur: "KRW" },
  { id: "IXIC", yahoo: "^IXIC", name: "Nasdaq", symbol: "IXIC", dp: 2, cur: "USD" },
  { id: "GSPC", yahoo: "^GSPC", name: "S&P 500", symbol: "GSPC", dp: 2, cur: "USD" },
  { id: "SOXL", yahoo: "SOXL", name: "Direxion SOXL", symbol: "SOXL", dp: 2, cur: "USD" },
  { id: "USDKRW", yahoo: "KRW=X", name: "USD/KRW", symbol: "KRW=X", dp: 2, cur: "KRW per USD" },
];
export const tickerById = (id) => TICKERS.find((t) => t.id === id);

const TZ_LABEL = { "Asia/Seoul": "KST", "America/New_York": "ET" };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const memo = new Map(); // url -> {t, value}; lives as long as the Durable Object stays warm

async function cachedJson(url, ttlSec, init = {}) {
  const hit = memo.get(url), now = Date.now();
  if (hit && now - hit.t < ttlSec * 1000) return hit.value;
  try {
    const r = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const value = await r.json();
    memo.set(url, { t: now, value });
    return value;
  } catch (e) {
    if (hit && now - hit.t < 6 * 3600 * 1000) return hit.value; // stale beats nothing
    throw new Error(`${url.split("?")[0]}: ${e.message}`);
  }
}

async function yahoo(sym, range, interval, ttl) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`;
  const j = await cachedJson(url, ttl);
  const res = j?.chart?.result?.[0];
  if (!res?.meta?.regularMarketPrice) throw new Error(`yahoo ${sym}: no data`);
  return res;
}

const repoJson = (env, id) => cachedJson(`https://raw.githubusercontent.com/${env.REPO}/main/data/${id}.json`, 300);

function marketState(meta) {
  const now = Date.now() / 1000, p = meta.currentTradingPeriod?.regular;
  return !!(p && now >= p.start && now < p.end);
}

export function timeIn(epochSec, tz) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(epochSec * 1000));
}
function dayIn(epochSec, tz) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(new Date(epochSec * 1000));
}
function asofText(meta, open) {
  const tz = meta.exchangeTimezoneName, label = TZ_LABEL[tz] || meta.timezone || "";
  const t = meta.regularMarketTime;
  return open ? `live ${timeIn(t, tz)} ${label}` : `close ${dayIn(t, tz)} (${label})`;
}

// Chart ranges for the home tiles: [Yahoo range, interval, cache seconds, label]. 1D is today's intraday line.
export const RANGES = { "1D": ["1d", "5m", 60, "today"], "1W": ["5d", "30m", 300, "1 week"], "1M": ["1mo", "1d", 900, "1 month"], "6M": ["6mo", "1d", 1800, "6 months"], "1Y": ["1y", "1wk", 3600, "1 year"] };

// One quote for a home-page tile: price, change on the day, and a line over the chosen range.
export async function quote(env, t, range = "1D") {
  try {
    const r = await yahoo(t.yahoo, "1d", "5m", 60);
    const m = r.meta, open = marketState(m);
    const prev = m.chartPreviousClose ?? m.previousClose;
    let [spark, times] = series(r), sparkLabel = "today", base = prev;
    const reg = m.currentTradingPeriod?.regular, tz = m.exchangeTimezoneName || "UTC";
    let session = reg ? [reg.start, reg.end] : null; // the 1D line is placed by clock time across the session
    const R = RANGES[range];
    if (R && range !== "1D") {
      try {
        const rr = await yahoo(t.yahoo, R[0], R[1], R[2]);
        const [closes, ts] = series(rr);
        if (closes.length > 1) { spark = [...closes.slice(0, -1), m.regularMarketPrice]; times = ts; sparkLabel = R[3]; base = closes[0]; session = null; }
      } catch (e) { /* keep today's line */ }
    }
    const opens = r.indicators?.quote?.[0]?.open || [], dayOpen = m.regularMarketOpen ?? opens.find((v) => v != null) ?? null;
    return { ...t, cur: m.currency && !t.cur ? m.currency : t.cur, price: m.regularMarketPrice, prev, dayOpen, base, open, spark, times, tz, session, range: sparkLabel === "today" ? "1D" : range,
      sparkLabel, asof: asofText(m, open), live: true };
  } catch (e) {
    const d = await repoJson(env, t.id);
    const b = d.bars, last = b[b.length - 1], prev = b[b.length - 2];
    const tail = b.slice(-30);
    return { ...t, price: last[4], prev: prev[4], dayOpen: last[1], open: false, spark: tail.map((x) => x[4]), times: tail.map((x) => Date.parse(x[0] + "T12:00:00Z") / 1000), tz: "UTC", range: "1M",
      sparkLabel: "30 days", asof: d.asof, live: false, err: e.message };
  }
}

// Closes with their timestamps (seconds), skipping the gaps Yahoo leaves as null.
function series(res) {
  const c = res.indicators?.quote?.[0]?.close || [], ts = res.timestamp || [], v = [], t = [];
  c.forEach((x, i) => { if (x != null && ts[i] != null) { v.push(x); t.push(ts[i]); } });
  return [v, t];
}

// Daily bars for a chart page, with today's bar following the live price.
export async function daily(env, t) {
  try {
    const r = await yahoo(t.yahoo, "1y", "1d", 120);
    const m = r.meta, q = r.indicators.quote[0], off = m.gmtoffset || 0, bars = [];
    r.timestamp.forEach((ts, i) => {
      const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
      if ([o, h, l, c].some((x) => x == null)) return;
      bars.push([new Date((ts + off) * 1000).toISOString().slice(0, 10), o, h, l, c, q.volume[i] || 0]);
    });
    if (bars.length < 61) throw new Error(`only ${bars.length} bars`);
    const last = bars[bars.length - 1];
    last[4] = m.regularMarketPrice; last[2] = Math.max(last[2], last[4]); last[3] = Math.min(last[3], last[4]);
    const open = marketState(m);
    return { ...t, bars, asof: asofText(m, open), open, live: true };
  } catch (e) {
    const d = await repoJson(env, t.id);
    return { ...t, bars: d.bars, asof: d.asof, open: false, live: false, err: e.message };
  }
}
