# kindle-dash-images

Images for a Kindle e-ink dashboard (1236x1648 for a Paperwhite 11th gen, grayscale; set in the `SIZE` file). Each chart is one ticker: 120 daily candles, 20- and 60-day moving averages, volume, and 6-month high and low.

| File | Ticker |
| --- | --- |
| `charts/KS11.png` | KOSPI |
| `charts/000660_KS.png` | SK hynix |
| `charts/IXIC.png` | Nasdaq Composite |
| `charts/GSPC.png` | S&P 500 |

Raw URL pattern: `https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main/charts/<file>.png`

Price data: Yahoo Finance. Snapshot only; not investment advice.

## How it updates

`.github/workflows/update-charts.yml` runs every 30 minutes on weekdays (and on demand from the Actions tab). It fetches daily bars from Yahoo Finance (`scripts/fetch.py`), renders `scripts/stock.html` once per ticker with headless Chromium (`scripts/render.js`), converts to 16-level grayscale (`scripts/gray.py`), and replaces `main` with a single fresh commit so the repo stays small. To add a ticker, add a line to `TICKERS` in `scripts/fetch.py`.

## Samples

`samples/` holds static layout mockups (`dashboard.png`, `news.png`, `nowplaying.png`, `agents.png`). The workflow doesn't redraw them, but keeps them on every run.

## Live pages from a Cloudflare Worker

`worker/` is a free Cloudflare Worker that draws the Kindle's image when it's asked for, so the clock and quotes are live instead of waiting for the 30-minute chart job. It lives at `https://kindle-dash.<your-subdomain>.workers.dev`:

| Link | What it does |
| --- | --- |
| `/kindle.png` | The image the Kindle shows. Answers `304 Not Modified` when nothing changed, so the Kindle skips the redraw. The Kindle adds `?bat=<0-100>&chg=<0|1>` so pages show its battery in the bottom-right corner. |
| `/` | Phone page: the four pages as big cards with live previews; tap one to show it. Settings hold the key, the clock's time zone and a by-hand Now playing. |
| `/show?page=<name>&key=<SHOW_KEY>` | Switch from a script or shortcut. `page=next` / `page=prev` step through the four pages. Add `&tz=Asia/Seoul` (any IANA zone) to change the clock. |
| `/nowplaying?key=…&title=…&artist=…&album=…` | Set the track by hand (GET or POST JSON), e.g. from an iPhone Shortcut. `clear=1` goes back to Last.fm or the sample. |
| `/instinct?key=…` (POST JSON) | Instinct's feed: `stocks`, `headlines` and `inbox` (see `worker/src/instinct.js`). `/instinct.json?key=…` shows what is stored. Claude adds its own Inbox items in `data/inbox-claude.json` (same item shape, public: no secrets). |
| `/page/<name>.png` | Preview any page without switching. |
| `/pages` | The pages, what's showing and the Kindle's last battery reading. |

The four pages, in swipe order:

- **Markets** (`home`): big clock, date, and KOSPI, SK hynix, Nasdaq and S&P 500 with today's line. Quotes come from Yahoo Finance's chart API, cached for a minute. If Yahoo refuses the Worker, it falls back to `data/*.json` from the chart job and says the quotes are delayed.
- **News** (`news`): live headlines from the RSS feeds in `NEWS_FEEDS` (`worker/wrangler.toml`; BBC World and NPR by default), refreshed every 10 minutes.
- **Now playing** (`nowplaying`): a track you set by hand in the last 30 minutes; otherwise your ListenBrainz "playing now" or last listen when the `LISTENBRAINZ_USER` repo secret is set (free; link Spotify in ListenBrainz's settings); otherwise Last.fm if `LASTFM_USER` and `LASTFM_API_KEY` are set; otherwise a sample. Re-run Deploy Worker after adding a secret. Covers come from Last.fm or the iTunes Search API, converted to grayscale by wsrv.nl.
- **Inbox** (`agents`, also `/page/inbox.png`): what needs you today, as Instinct sends it (email, calendar, reminders, the vault, things you said). Urgent items get a black bar. The page keeps the name `agents` so the Kindle's swipe list needs no change.

The live candlestick charts are still there by name (`KS11`, `000660_KS`, `IXIC`, `GSPC`) for `/show` and `/page/`, just not on the phone page.

**Why it draws pixels itself:** the Workers free plan allows about 10 ms of CPU per request. A headless browser or an SVG renderer takes far longer, so the Worker draws with its own small renderer (`worker/src/canvas.js`) using pre-rasterised Atkinson Hyperlegible glyphs (`worker/src/font.bin`, rebuilt with `npm run build-font`). A page takes about 3-4 ms to draw and 3 ms to compress, it is drawn at most once a minute, and the Kindle's other checks get a 304.

**Deploy:** `.github/workflows/deploy-worker.yml` deploys on every push to `main` that touches `worker/`, or from the Actions tab. It needs three repo secrets: `CLOUDFLARE_API_TOKEN` (the "Edit Cloudflare Workers" token template), `CLOUDFLARE_ACCOUNT_ID`, and `SHOW_KEY` (a password you choose for switching pages). Nothing secret is in the repo.

**Point the Kindle at it** (over SSH, e.g. from Termius):

```
curl -fsSL https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main/kindle/install.sh | KDASH_URL=https://kindle-dash.<your-subdomain>.workers.dev/kindle.png KDASH_KEY=<your SHOW_KEY> sh
```

**Swipe on the Kindle:** with `SHOW_KEY=` set in `/mnt/us/kindledash/config` (or `KDASH_KEY=` on the install line), swipe left for the next page and right for the previous one; hold a finger still for 3 seconds to stop the dashboard and get the Kindle back (it stays stopped until `kdash start` or a reboot). `kindle/swipe.lua` runs on KOReader's LuaJIT, finds the touchscreen in `/proc/bus/input/devices`, and grabs it. The Kindle's home screen holds the touchscreen too, so while swipe is on kdash stops it (`STOP_GUI=auto`) and starts it again when the dashboard stops; Wi-Fi and SSH keep running. Tap to press things on the screen: on Markets, tap 1D/1W/1M/6M/1Y to change the chart range or a stock to open its chart (tap the chart to go back). Set `SWIPE_DEBUG=1` to log every touch; if taps land in the wrong place, `SWIPE_FLIP_Y=1` (or the swipe settings above) fixes the panel's direction. The Kindle keeps a copy of each page (`SWIPE_PAGES`, refreshed every `PREFETCH_EVERY` seconds), so a swipe draws the next page straight away without the black flash (every `SWIPE_FULL_EVERY`th swipe, 10 by default, flashes to clear ghosting; new images likewise flash only every `FULL_EVERY`th time, 20 by default), then tells the Worker so the phone page agrees and a fresh copy follows a moment later. Its log lines (`kdash status`) show each swipe; if swipes go the wrong way or are missed, set `SWIPE_FLIP=1`, `SWIPE_SWAP_XY=1` or a smaller `SWIPE_MIN=` in the config.

**Tailscale (SSH from anywhere):** `kindle/tailscale.sh` puts the Kindle on your tailnet at a fixed `100.x` address. It runs Tailscale's static `arm` build in userspace mode, and connections to that address reach the Kindle's own SSH server (log in as root with your usual password). Setup, once, over SSH: make an auth key at https://login.tailscale.com/admin/settings/keys, then run `sh /mnt/us/kindledash/tailscale.sh setup tskey-auth-…` on the Kindle. The key is used once and deleted. The dashboard starts Tailscale on every boot after that. In the admin console, turn off key expiry for the `kindle` machine. `tailscale.sh status|ip|stop|remove` manage it.

**Free-plan use:** the page on screen is checked every 5 s (`INTERVAL`) and the other three every 60 s (`PREFETCH_EVERY`): about 21,600 requests a day, under the 100,000 a day the free plan allows. The Durable Object stays awake either way (about 11,000 of the 13,000 GB-s a day allowed), so checking more often doesn't change that.

## Run it on the Kindle with no computer

`kindle/` holds a small script that runs on the Kindle itself. It checks the Worker's image every 5 seconds, redraws only when the image changed, keeps the Kindle awake, keeps the last image when Wi-Fi drops, and starts again after a reboot (an upstart job in `/etc/upstart/kindledash.conf`). It also restarts Jobman's Wi-Fi SSH at boot.

Page content and layout live in the Worker, so changing them needs only a Worker deploy. Adding, removing or renaming a page also needs `SWIPE_PAGES=` in the Kindle's config (then `kdash stop` and `kdash start`). Changes to the files in `kindle/` need the installer run again.

**Network:** the Kindle's own list of trusted certificates is too old for today's HTTPS, so the installer puts a current one (`cacert.pem`, from curl.se) next to the script and every request checks against it. If that check ever fails, kdash logs it once and skips certificate checks until it restarts. The router's DNS can time out, so kdash puts `PUBLIC_DNS` (1.1.1.1, 8.8.8.8) ahead of it in `/etc/resolv.conf`, checking before each fetch because the Kindle rewrites that file when Wi-Fi reconnects. Setting your router to hand out 1.1.1.1 fixes it for every device.

Install over SSH (from a phone app such as Termius is fine):

```
curl -fsSL https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main/kindle/install.sh | sh
```

Control it with `sh /mnt/us/kindledash/kdash start|stop|status|redraw|disable|enable|uninstall`. Settings are in `/mnt/us/kindledash/config` (an existing config is kept when you reinstall). To stop it without SSH, plug the Kindle in as a USB drive and add an empty file named `disabled` in the `kindledash` folder.
