# kindle-dash-images

Images for a Kindle e-ink dashboard (1072x1448, grayscale). Each chart is one ticker: 120 daily candles, 20- and 60-day moving averages, volume, and 6-month high and low.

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

## Run it on the Kindle with no computer

`kindle/` holds a small script that runs on the Kindle itself. It downloads the pages from this repo, shows them one after another with `eips`, keeps the Kindle awake, falls back to the last good copy when Wi-Fi drops, and starts again after a reboot (an upstart job in `/etc/upstart/kindledash.conf`). It also restarts Jobman's Wi-Fi SSH at boot.

Install over SSH (from a phone app such as Termius is fine):

```
curl -fsSL https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main/kindle/install.sh | sh
```

Control it with `sh /mnt/us/kindledash/kdash start|stop|status|disable|enable|uninstall`. Settings (pages, seconds per page, full-refresh rate) are in `/mnt/us/kindledash/config`. To stop it without SSH, plug the Kindle in as a USB drive and add an empty file named `disabled` in the `kindledash` folder.
