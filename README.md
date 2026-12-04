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

## What the Kindle shows: `current.png`

The Kindle shows one file, `current.png` at the top of this repo. Change that file and the Kindle picks it up on its next check. Ways to change it:

- **Phone or browser:** Actions tab → **Show on Kindle** → Run workflow → pick a page, or paste another repo path or any https image link. Links are fitted to the screen size.
- **Mac with the GitHub CLI:** `gh workflow run show.yml -R jasonparkjiwon-hash/kindle-dash-images -f page=samples/news.png`
- **By hand:** upload a 1236x1648 PNG named `current.png` on github.com (Add file → Upload files).

If `current.png` is one of the charts, the chart workflow refreshes it along with the chart. The chart workflow won't overwrite a `current.png` change that lands while it is running; it skips that push and tries again on its next run.

## Run it on the Kindle with no computer

`kindle/` holds a small script that runs on the Kindle itself. It checks `current.png` through GitHub's API (which sees a new commit right away, unlike raw.githubusercontent.com, which can lag about 5 minutes), redraws only when the image changed, keeps the Kindle awake, keeps the last image when Wi-Fi drops, and starts again after a reboot (an upstart job in `/etc/upstart/kindledash.conf`). It also restarts Jobman's Wi-Fi SSH at boot.

How fast: GitHub allows 60 anonymous API calls an hour per home IP, so it checks every 90 seconds by default. Put a GitHub token (no scopes needed) in `TOKEN=` in the config and it checks every 15 seconds; unchanged checks then don't count against the limit. If the limit is hit, it falls back to the raw link for that check.

Install over SSH (from a phone app such as Termius is fine):

```
curl -fsSL https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main/kindle/install.sh | sh
```

Control it with `sh /mnt/us/kindledash/kdash start|stop|status|redraw|disable|enable|uninstall`. Settings are in `/mnt/us/kindledash/config` (an old rotating-pages config is moved to `config.old` on install). To stop it without SSH, plug the Kindle in as a USB drive and add an empty file named `disabled` in the `kindledash` folder.
