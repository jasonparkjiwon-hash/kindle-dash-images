// Instinct (Jason's personal agent) feeds the Markets, News and Inbox pages.
//
//   POST /instinct?key=<INSTINCT_KEY>   body: the JSON below
//   GET  /instinct?key=…&data=<url-encoded JSON>   same thing, for an agent that can only open links
//   GET  /instinct                      a small form to paste the JSON into (for a browser agent)
//   GET  /instinct.json?key=…           what the Worker holds now (key needed: the inbox is private)
//
// {
//   "stocks": [                          up to 6 tiles, in order; replaces the list
//     {"symbol": "^KS11", "name": "KOSPI"},                          live price from Yahoo
//     {"symbol": "005930.KS", "name": "Samsung", "price": 71200, "change_pct": -1.2}   Instinct's own numbers
//   ],
//   "headlines": [                       up to 15; the page sorts them newest first; replaces the list
//     {"title": "…", "source": "Reuters", "topic": "Markets", "url": "https://…", "at": "2026-12-04T10:05:00Z"}
//   ],
//   "inbox": [                           up to 20, what needs Jason today, most important first; replaces the list
//     {"title": "Reply to Mina about Friday", "source": "Email", "from": "Mina Lee", "at": "2026-12-04T15:00:00+09:00",
//      "note": "she asked twice", "urgent": true, "status": "todo"}
//                                        status: "todo" (needs him, the default), "done" or "fyi"; todo fills the top
//                                        half of the page, done and FYI the bottom half
//   ],                                   source is free text: Email, Calendar, Reminders, Vault, "You said", …
//                                        at = when it happens or is due (optional); [] means nothing needs him
//   "clear": "stocks" | "headlines" | "inbox" | "all"   go back to the built-in tickers / RSS feeds / an empty inbox
// }
// Any part can be sent on its own; the others are kept.

export const MAX_STOCKS = 6, MAX_HEADLINES = 15, MAX_INBOX = 20;
export const HEADLINES_FRESH_H = 24; // after this long without an update, News falls back to the RSS feeds

const str = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const num = (v) => (v === null || v === undefined || v === "" || !isFinite(+v) ? null : +v);
const when = (v) => {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v; // seconds or ms
  return Date.parse(v) || 0;
};

// Checks and trims what Instinct sent; returns {stocks?, headlines?, clear?} or throws with a reason.
export function parseFeed(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("send a JSON object with stocks and/or headlines");
  const out = {};
  if (d.clear != null) {
    if (!["stocks", "headlines", "inbox", "all"].includes(d.clear)) throw new Error('clear must be "stocks", "headlines", "inbox" or "all"');
    out.clear = d.clear;
  }
  if (d.stocks != null) {
    if (!Array.isArray(d.stocks)) throw new Error("stocks must be a list");
    out.stocks = d.stocks.slice(0, MAX_STOCKS).map((s, i) => {
      if (typeof s === "string") s = { symbol: s };
      const symbol = str(s.symbol, 24).toUpperCase();
      const name = str(s.name, 28) || symbol;
      if (!symbol && !s.name) throw new Error(`stocks[${i}] needs a symbol or a name`);
      const price = num(s.price);
      let prev = num(s.prev);
      if (price != null && prev == null) {
        const pct = num(s.change_pct), ch = num(s.change);
        if (pct != null && pct > -100) prev = price / (1 + pct / 100);
        else if (ch != null) prev = price - ch;
        else prev = price;
      }
      const spark = Array.isArray(s.spark) ? s.spark.map(num).filter((x) => x != null).slice(-120) : [];
      const dp = num(s.dp) ?? (price != null && Math.abs(price) >= 10000 ? 0 : 2);
      return { symbol, name, price, prev, spark, dp: Math.max(0, Math.min(4, Math.round(dp))), note: str(s.note, 40) };
    });
  }
  if (d.headlines != null) {
    if (!Array.isArray(d.headlines)) throw new Error("headlines must be a list");
    out.headlines = d.headlines.slice(0, MAX_HEADLINES).map((h) => (typeof h === "string" ? { title: h } : h))
      .map((h) => ({ title: str(h.title, 240), source: str(h.source || h.outlet, 24) || "Radar", topic: str(h.topic, 20), url: /^https?:\/\//.test(h.url || "") ? str(h.url, 500) : "", at: when(h.at || h.published) }))
      .filter((h) => h.title);
  }
  if (d.inbox != null) {
    if (!Array.isArray(d.inbox)) throw new Error("inbox must be a list");
    out.inbox = d.inbox.slice(0, MAX_INBOX).map((x) => (typeof x === "string" ? { title: x } : x || {}))
      .map((x) => ({ title: str(x.title || x.subject, 200), status: ["done", "fyi"].includes(String(x.status).toLowerCase()) ? String(x.status).toLowerCase() : "todo", source: str(x.source, 20), from: str(x.from, 40), note: str(x.note, 120),
        at: when(x.at || x.due || x.start), allDay: !!x.all_day || !!x.allDay, urgent: !!x.urgent || x.priority === "high" }))
      .filter((x) => x.title);
  }
  if (!out.clear && !out.stocks && !out.headlines && !out.inbox) throw new Error("nothing to update: send stocks, headlines, inbox or clear");
  return out;
}

// Merges a parsed update into the stored state ({stocks, stocksAt, headlines, headlinesAt}).
export function applyFeed(cur = {}, upd, nowMs = Date.now()) {
  const s = { ...cur };
  if (upd.clear === "stocks" || upd.clear === "all") { delete s.stocks; delete s.stocksAt; }
  if (upd.clear === "headlines" || upd.clear === "all") { delete s.headlines; delete s.headlinesAt; }
  if (upd.clear === "inbox" || upd.clear === "all") { delete s.inbox; delete s.inboxAt; }
  if (upd.stocks) { s.stocks = upd.stocks; s.stocksAt = nowMs; }
  if (upd.headlines) { s.headlines = upd.headlines; s.headlinesAt = nowMs; }
  if (upd.inbox) { s.inbox = upd.inbox; s.inboxAt = nowMs; }
  return s;
}

export const freshHeadlines = (s, nowMs = Date.now()) =>
  s?.headlines?.length && nowMs - (s.headlinesAt || 0) < HEADLINES_FRESH_H * 3600e3 ? s.headlines : null;

// A form for a browser agent: key + JSON, posted back to /instinct.
export const instinctForm = (msg = "") => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kindle feed from Instinct</title>
<style>body{font:16px/1.4 system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px}textarea,input{width:100%;box-sizing:border-box;font:14px ui-monospace,monospace;padding:8px}textarea{height:320px}button{font:inherit;padding:10px 18px;margin-top:10px}</style>
</head><body><h1>Kindle feed</h1>
<p>Paste the JSON with <code>stocks</code> and/or <code>headlines</code> and press Send.</p>
${msg ? `<p id="result"><b>${msg.replace(/[<&>]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;" })[c])}</b></p>` : ""}
<form method="post" action="/instinct">
<label>Key<br><input name="key" type="password" autocomplete="off"></label><br><br>
<label>JSON<br><textarea name="data" placeholder='{"stocks":[{"symbol":"^KS11","name":"KOSPI"}],"headlines":[{"title":"…","source":"Reuters"}],"inbox":[{"title":"…","source":"Email"}]}'></textarea></label>
<button type="submit">Send</button></form></body></html>`;

// Jason wants Korean only in lyrics: Korean text in a headline or Inbox item is translated to English
// once, when Instinct sends it, with Workers AI (binding AI, free daily allowance). Without the binding,
// or if a call fails, the text stays as sent and the pages romanize it when drawn.
export async function translateFeed(env, upd) {
  if (!env.AI) return upd;
  const { hasHangul } = await import("./roman.js");
  const jobs = [];
  const tr = (obj, key) => {
    if (!obj || typeof obj[key] !== "string" || !hasHangul(obj[key])) return;
    jobs.push(env.AI.run("@cf/meta/m2m100-1.2b", { text: obj[key], source_lang: "korean", target_lang: "english" })
      .then((r) => { const t = String(r?.translated_text || "").trim(); if (t) obj[key] = t; })
      .catch(() => {}));
  };
  for (const h of upd.headlines || []) { tr(h, "title"); tr(h, "topic"); tr(h, "source"); }
  for (const x of upd.inbox || []) for (const k of ["title", "note", "from", "source"]) tr(x, k);
  for (const s of upd.stocks || []) tr(s, "name");
  await Promise.all(jobs);
  return upd;
}
