// Checks the Yahoo parsing and the repo fallback with a mocked fetch. Run from worker/: node test/data-test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { quote, daily, tickerById } from "../src/data.js";
const yahoo1d = readFileSync(new URL("./fixtures/yahoo-ixic-1d.json", import.meta.url), "utf8");
const repo = (id) => readFileSync(new URL(`../../data/${id}.json`, import.meta.url), "utf8");
const env = { REPO: "x/y" };
let yahooUp = true;
globalThis.fetch = async (url) => {
  if (url.includes("finance.yahoo.com")) {
    if (!yahooUp) return new Response("Too Many Requests", { status: 429 });
    if (url.includes("range=1d")) return new Response(yahoo1d);
    // build a 1y daily response from the repo snapshot
    const d = JSON.parse(repo("IXIC")), b = d.bars;
    const res = { meta: { ...JSON.parse(yahoo1d).chart.result[0].meta }, timestamp: b.map((x) => Date.parse(x[0] + "T14:30:00Z") / 1000),
      indicators: { quote: [{ open: b.map((x) => x[1]), high: b.map((x) => x[2]), low: b.map((x) => x[3]), close: b.map((x) => x[4]), volume: b.map((x) => x[5]) }] } };
    return new Response(JSON.stringify({ chart: { result: [res] } }));
  }
  const m = url.match(/data\/(\w+)\.json/); if (m) return new Response(repo(m[1]));
  return new Response("nope", { status: 404 });
};
const t = tickerById("IXIC");
let q = await quote(env, t);
assert.equal(q.live, true); assert.equal(q.price, 24270.92); assert.equal(q.prev, 24773.02); assert.equal(q.spark.length, 35);
assert.match(q.asof, /ET/); console.log("yahoo quote ok:", q.asof);
assert.equal(q.times.length, q.spark.length); assert.equal(q.cur, "USD"); assert.equal(q.tz, "America/New_York"); assert.equal(q.session.length, 2); assert.equal(q.range, "1D");
let d = await daily(env, t);
assert.equal(d.live, true); assert.equal(d.bars.at(-1)[4], 24270.92); console.log("yahoo daily ok:", d.bars.length, "bars");
yahooUp = false;
const q2 = await quote(env, tickerById("KS11"));
assert.equal(q2.live, false); assert.ok(q2.price > 0); console.log("fallback ok:", q2.asof, q2.err);
console.log("all good");
