// Checks how the Worker reads Instinct's feed. Run from worker/: node test/instinct-test.mjs
import assert from "node:assert/strict";
import { parseFeed, applyFeed, freshHeadlines, MAX_STOCKS } from "../src/instinct.js";

const u = parseFeed({
  stocks: ["^ks11", { symbol: "005930.KS", name: "Samsung Electronics Co", price: 71200, change_pct: -1.2 }, { name: "Gold", price: 2650.5, change: 10 }, { symbol: "NVDA" }, { symbol: "AAPL" }, { symbol: "MSFT" }, { symbol: "TOO-MANY" }],
  headlines: [{ title: "  Lead   story ", source: "Reuters", url: "javascript:alert(1)", at: "2026-12-04T10:00:00Z" }, "Bare string headline", { title: "" }, { title: "Epoch", at: 1764842400 }],
});
assert.equal(MAX_STOCKS, 6); assert.equal(u.stocks.length, MAX_STOCKS); // the 7th is dropped
assert.deepEqual([u.stocks[0].symbol, u.stocks[0].name, u.stocks[0].price], ["^KS11", "^KS11", null]);
assert.equal(u.stocks[1].name.length <= 28, true);
assert.equal(Math.round(u.stocks[1].prev), Math.round(71200 / 0.988)); assert.equal(u.stocks[1].dp, 0);
assert.equal(u.stocks[2].prev, 2640.5); assert.equal(u.stocks[2].dp, 2);
assert.equal(u.headlines.length, 3);
assert.equal(u.headlines[0].title, "Lead story"); assert.equal(u.headlines[0].url, ""); assert.equal(u.headlines[0].at, Date.parse("2026-12-04T10:00:00Z"));
assert.equal(u.headlines[1].source, "Radar"); assert.equal(u.headlines[2].at, 1764842400000);
console.log("parse ok");

for (const bad of [null, [], {}, { stocks: "AAPL" }, { headlines: {} }, { clear: "everything" }]) assert.throws(() => parseFeed(bad));
console.log("bad input refused ok");

const t = Date.parse("2026-12-04T12:00:00Z");
let s = applyFeed({}, u, t);
assert.equal(s.stocksAt, t); assert.equal(s.headlinesAt, t);
s = applyFeed(s, parseFeed({ headlines: [{ title: "Only news" }] }), t + 1000);
assert.equal(s.stocks.length, MAX_STOCKS, "a headlines-only update keeps the stocks"); assert.equal(s.headlines.length, 1);
assert.ok(freshHeadlines(s, t + 23 * 3600e3)); assert.equal(freshHeadlines(s, t + 25 * 3600e3), null);
s = applyFeed(s, parseFeed({ clear: "stocks" }), t);
assert.equal(s.stocks, undefined); assert.equal(s.headlines.length, 1);
console.log("merge ok\nall good");
