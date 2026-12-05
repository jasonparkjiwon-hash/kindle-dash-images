// Renders every live page from the repo's data/*.json into test/out/ and prints render times.
// Run from worker/: node test/render-local.mjs
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { loadFont } from "../src/canvas.js";
import { renderHome, renderChart, renderNews, renderNowPlaying, renderInbox } from "../src/pages.js";
import { decodePng } from "../src/png.js";
import { SAMPLE_TRACK } from "../src/feeds.js";
import { TICKERS } from "../src/data.js";
import { parseFeed } from "../src/instinct.js";

const font = loadFont(readFileSync(new URL("../src/font.bin", import.meta.url)), readFileSync(new URL("../src/hangul.bin", import.meta.url)));
// Tickers without a data file yet (added before the chart workflow's next run) borrow KOSPI's bars.
const dataFile = (id) => { try { return readFileSync(new URL(`../../data/${id}.json`, import.meta.url)); } catch { return readFileSync(new URL("../../data/KS11.json", import.meta.url)); } };
const data = Object.fromEntries(TICKERS.map((t) => [t.id, JSON.parse(dataFile(t.id))]));
mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
const bat = { level: 84, charging: false, ip: "192.168.1.142" };
const now = new Date(), tz = process.env.TZ_NAME || "Asia/Seoul";

async function out(name, fn) {
  let best = Infinity, png;
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); const c = fn(); const t1 = performance.now(); png = await c.png(); const t2 = performance.now(); best = Math.min(best, t2 - t0); if (i === 4) console.log(`${name}: draw ${(t1 - t0).toFixed(1)} ms, png ${(t2 - t1).toFixed(1)} ms, ${(png.length / 1024).toFixed(0)} KB`); }
  writeFileSync(new URL(`./out/${name}.png`, import.meta.url), png);
}
const dayTs = (iso) => Date.parse(iso + "T12:00:00Z") / 1000;
const quotes = TICKERS.map((t) => { const b = data[t.id].bars; return { ...t, price: b.at(-1)[4], prev: b.at(-2)[4], dayOpen: b.at(-1)[1], open: t.id === "IXIC", spark: b.slice(-30).map((x) => x[4]), times: b.slice(-30).map((x) => dayTs(x[0])), tz: "UTC", range: "1M", sparkLabel: "30 days", asof: data[t.id].asof, live: true }; });
// 1D: a made-up intraday walk from the previous close to the price, 5-minute bars across each market's session
const intraday = (q) => {
  const kr = /KS|KRW/.test(q.yahoo), tzx = kr ? "Asia/Seoul" : "America/New_York";
  const day = Date.parse("2026-12-04T00:00:00Z") / 1000, start = kr ? day : day + 14.5 * 3600, end = start + 6.5 * 3600;
  const n = q.open ? 50 : 79, spark = [], times = [];
  let seed = q.price % 97;
  for (let i = 0; i < n; i++) { seed = (seed * 9301 + 49297) % 233280; const f = i / (n - 1); spark.push(q.prev + (q.price - q.prev) * f + (seed / 233280 - 0.5) * Math.abs(q.price - q.prev) * 0.35 * Math.sin(Math.PI * f)); times.push(start + i * 300); }
  spark[n - 1] = q.price;
  return { ...q, spark, times, tz: tzx, session: [start, end], range: "1D", sparkLabel: "today", base: q.prev };
};
await out("home", () => renderHome(font, { quotes: quotes.map(intraday), tz, now, bat }));
await out("home-1m", () => renderHome(font, { quotes: quotes.map((q) => ({ ...q, sparkLabel: "1 month", base: q.spark[0] })), tz, now, bat, range: "1M" }));
const tail = (q, k, rng) => { const b = data[q.id].bars.slice(-k); return { ...q, spark: b.map((x) => x[4]), times: b.map((x) => dayTs(x[0])), range: rng, base: b[0][4] }; };
await out("home-6m", () => renderHome(font, { quotes: quotes.map((q) => tail(q, 120, "6M")), tz, now, bat, range: "6M" }));
await out("home-1w", () => renderHome(font, { quotes: quotes.map((q) => tail(q, 5, "1W")), tz, now, bat, range: "1W" }));
for (const t of TICKERS) await out(t.id, () => renderChart(font, { d: { ...t, bars: data[t.id].bars, asof: data[t.id].asof, live: true }, tz, now }));

const t0 = Date.now() - 3600e3;
const items = [
  ["BBC", "Blast at Russia’s main nuclear arms research centre kills five, but officials say no radiation leaked"],
  ["NPR", "Takeaways from a combative Senate hearing for Nvidia CEO Jensen Huang"],
  ["BBC", "Head of Nobel Peace Prize committee won’t get second term in rare move with global implications"],
  ["NPR", "Washington state judge halts voter-approved ban on transgender girls in girls school sports"],
  ["BBC", "Navy commander among four Syrian officers killed in attack in Saudi Arabia"],
  ["NPR", "Trump signs 63 pardons and commutations, including for drug charges"],
  ["BBC", "NASA’s Europa Clipper buzzes Earth on its way to Jupiter and its icy moon"],
  ["NPR", "Café owners in Seoul brace for a cold winter as prices rise — again"],
  ["BBC", "One more headline that should not fit on the page at all"],
].map(([source, title], i) => ({ source, title, at: t0 + i * 400e3 }));
await out("news", () => renderNews(font, { items, tz, now, feeds: "BBC News, NPR", bat }));
const art = decodePng(readFileSync(new URL("./fixtures/cover.png", import.meta.url)));
const track = { ...SAMPLE_TRACK, source: "Last.fm", recent: [{ title: "Goldie", artist: "A$AP Rocky", at: now / 1000 - 300 }, { title: "PMW (All I Really Need)", artist: "A$AP Rocky", at: now / 1000 - 560 }, { title: "Fashion Killa", artist: "A$AP Rocky", at: now / 1000 - 900 }] };
await out("nowplaying", () => renderNowPlaying(font, { track, art, tz, now, bat }));
const ko = { title: "너의 밤이 되어줄게 (Feat. 용준형 of BEAST)", artist: "Realslow, 용준형", album: "너의 밤이 되어줄게", playing: false, at: Date.now() / 1000 - 7200, source: "ListenBrainz",
  recent: [{ title: "고백", artist: "델리스파이스", at: Date.now() / 1000 - 7300 }, { title: "Insomnia", artist: "Realslow", at: Date.now() / 1000 - 7500 }] };
const lyr = { synced: true, lines: [["Ooh, you know that I love you (oh)", 0], ["Can't you see my eye?", 4000], ["There's only one the Realslow", 8000], ["내가 달리는 길은 love, love, love, love", 12000], ["허나 그 길엔 온통 덫, 덫, 덫, 덫", 16000], ["피할 수 없는 함정은 맘의 겁, 겁, 겁, 겁", 20000], ["", 23000], ["마치 늪처럼 용기를 삼켜 점점", 24000], ["난 작아져 사라져가는 얼굴의 밝은 표정", 28000], ["내 고백에 등 돌린 채 외면할까 봐 자꾸 두려워", 32000], ["바늘 같은 걱정을 베고서 오지 않는 잠을 청하고", 36000], ["꿈보다 더 생생한 네 생각 때문에 끝내 밤을 새워", 40000], ["Feels like insomnia, ah", 44000], ["Feels like insomnia, ah", 48000], ["Feels like insomnia, ah", 52000], ["너라는 곳을 향해 외로워도 가는 길", 56000], ["Love, love, love, love", 60000], ["몇 번을 넘어져도 일어서 갈 테지", 64000]].map(([s, t]) => ({ s, t })) };
await out("nowplaying-lyrics", () => renderNowPlaying(font, { track: { ...ko, source: "Spotify", playing: true, duration: 206000 }, art, tz, now, bat, lyr, pos: 17000 }));
await out("nowplaying-lyrics-short", () => renderNowPlaying(font, { track: { title: "Goldie", artist: "A$AP Rocky", album: "LONG.LIVE.A$AP", source: "Spotify", playing: true, duration: 206000 }, art, tz, now, bat, lyr, pos: 17000 }));
await out("nowplaying-ko", () => renderNowPlaying(font, { track: ko, art: null, tz, now, bat }));
await out("nowplaying-noart", () => renderNowPlaying(font, { track: SAMPLE_TRACK, art: null, tz, now }));
const h = (hrs) => now.getTime() + hrs * 3600e3;
const inbox = [
  { title: "Reply to Mina about Friday's dinner", source: "Email", from: "Mina Lee", note: "she asked twice", at: h(-30), urgent: true },
  { title: "Dentist", source: "Calendar", note: "Gangnam Smile Clinic", at: h(2) },
  { title: "Pay the KT internet bill", source: "Reminders", at: h(0), allDay: true, urgent: true },
  { title: "엄마한테 전화하기", source: "You said", note: "on Tuesday's call", at: 0 },
  { title: "Review the news radar config after two weeks of links", source: "Vault", note: "memory/projects/News radar", at: h(26) },
  { title: "Flight to Seoul: check in opens", source: "Email", from: "Korean Air", at: h(80) },
  { title: "Sign the lease renewal before the agent's deadline and send the scan back", source: "Email", from: "Juba Homes", note: "PDF attached, two pages to sign", at: h(5) },
  { title: "Tenth item that should not fit", source: "Email" },
  { title: "Booked the Seoul hotel for 18–22 Dec", source: "Instinct", note: "Lotte City Hotel Mapo", status: "done" },
  { title: "Cancelled the unused Disney+ subscription", source: "Email", status: "done" },
  { title: "Package from Coupang arrives tomorrow", source: "Email", from: "Coupang", status: "fyi" },
  { title: "KOSPI closed up 3.2% on chip stocks", source: "News radar", status: "fyi" },
  { title: "Mina moved dinner to 8 pm", source: "Messages", status: "fyi" },
  { title: "Paid the October card bill", source: "Bank", status: "done" },
].map((x) => ({ from: "", note: "", allDay: false, urgent: false, status: "todo", id: x.title.toLowerCase(), ...x }));
await out("inbox", () => renderInbox(font, { data: { items: inbox, at: now.getTime() - 600e3 }, tz, now, bat: { level: 12, charging: true } }));
// Through parseFeed, as the Worker does, so dates in the file ("at") become times.
const claudeItems = parseFeed({ inbox: JSON.parse(readFileSync(new URL("../../data/inbox-claude.json", import.meta.url))).inbox }).inbox.map((x) => ({ ...x, source: x.source || "Claude" }));
await out("inbox-claude-only", () => renderInbox(font, { data: { items: claudeItems, at: 0, claudeAt: now.getTime() - 300e3 }, tz, now, bat }));
await out("inbox-empty", () => renderInbox(font, { data: { items: [], at: now.getTime() - 26 * 3600e3 }, tz, now, bat }));
await out("inbox-waiting", () => renderInbox(font, { data: null, tz, now, bat }));

// Instinct's feed: two stocks with its own numbers next to two live ones, and radar headlines (Korean too).
const iq = [
  { name: "KOSPI", symbol: "^KS11", dp: 2, price: 2712.4, prev: 2690.1, open: true, spark: quotes[0].spark, sparkLabel: "today", asof: "live 14:05 KST", live: true },
  { name: "Samsung", symbol: "005930.KS", dp: 0, price: 71200, prev: 72065, open: false, spark: [], sparkLabel: "after earnings", asof: "Instinct 14:02", live: false, fromInstinct: true },
  { name: "Nvidia", symbol: "NVDA", dp: 2, price: 181.3, prev: 178.9, open: false, spark: [], sparkLabel: "", asof: "Instinct 14:02", live: false, fromInstinct: true },
  { name: "Gold", symbol: "GC=F", price: null, spark: [] },
];
await out("home-instinct", () => renderHome(font, { quotes: iq, tz, now, bat, footer: "Stocks picked by Instinct · live quotes from Yahoo Finance" }));
const radar = [
  ["Reuters", "Nvidia’s Huang to testify again as Senate widens chip export probe"],
  ["Yonhap", "한국은행, 기준금리 동결… 내년 상반기 인하 가능성 시사"],
  ["FT", "Samsung wins HBM4 qualification for Nvidia’s next accelerator"],
  ["Foreign Affairs", "The new geopolitics of undersea cables"],
  ["Quanta", "A decades-old conjecture about prime gaps falls"],
  ["Bloomberg", "Treasury yields climb as traders pare bets on a January rate cut after strong payrolls"],
  ["Stratechery", "The economics of inference are changing faster than the hyperscalers' capex plans"],
  ["Yonhap", "SK하이닉스, 4분기 HBM 출하량 사상 최대 전망"],
  ["War on the Rocks", "What the Red Sea campaign taught navies about cheap drones and expensive missiles"],
  ["Science", "A new malaria vaccine cuts infections by three quarters in a large trial in Burkina Faso"],
  ["Reuters", "Oil slips as OPEC+ weighs a longer output pause"],
  ["Yonhap", "코스피, 외국인 순매수에 2% 상승 마감"],
  ["NYT", "Inside the race to build the first gigawatt data center in Texas"],
  ["Quanta", "Physicists measure the shape of a single photon for the first time"],
  ["FT", "Europe's carmakers ask Brussels to delay the 2027 emissions targets"],
].map(([source, title], i) => ({ source, title, topic: ["AI", "Korea", "Markets", "Geopolitics", "Science", "Markets", "AI", "Korea", "Geopolitics", "Science", "Markets", "Korea", "AI", "Science", "Geopolitics"][i], at: Date.now() - (i + 1) * 900e3 }));
await out("news-instinct", () => renderNews(font, { items: radar, tz, now, footer: "Instinct news radar · updated 14:02", bat }));
