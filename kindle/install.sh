#!/bin/sh
# Install: curl -fsSL <raw url>/kindle/install.sh | sh
set -e
REPO=${KDASH_REPO:-https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main}
D=/mnt/us/kindledash
if grep -q androidboot.veritymode /proc/cmdline 2>/dev/null; then echo "This Kindle is rootless; can't add a boot job."; exit 1; fi
# Older Kindle certificate bundles can fail on GitHub's HTTPS, so fall back to -k, then wget.
get() { curl -fsSL -m 30 "$1" -o "$2" 2>/dev/null || curl -fsSLk -m 30 "$1" -o "$2" 2>/dev/null || wget -q -T 30 --no-check-certificate -O "$2" "$1" || { echo "Download failed: $1"; exit 1; }; }
command -v curl >/dev/null 2>&1 || echo "Note: curl not found, using wget"
mkdir -p "$D/cache"
get "$REPO/kindle/kdash" "$D/kdash"
# Keep an existing config.
[ -f "$D/config" ] || get "$REPO/kindle/config" "$D/config"
# The old default was a check every 15 s; now the page on screen is checked every 5 s and the others every 60 s.
sed -i -e "s|^INTERVAL=15\$|INTERVAL=5|" -e "s|^INTERVAL=15[ #].*|INTERVAL=5       # seconds between checks of the page on screen|" "$D/config"
# Old defaults flashed the screen on every new image (FULL_EVERY=1) and every 5th swipe; now every 20th and 10th.
sed -i -e "s|^FULL_EVERY=1\$|FULL_EVERY=20|" -e "s|^FULL_EVERY=1[ #].*|FULL_EVERY=20    # new images draw without the black flash; every Nth one flashes to clear ghosting (1 = always flash)|" \
  -e "s|^SWIPE_FULL_EVERY=5\$|SWIPE_FULL_EVERY=10|" -e "s|^SWIPE_FULL_EVERY=5[ #]\(.*\)|SWIPE_FULL_EVERY=10 \1|" "$D/config"
sed -i -e "s|^REDRAW_EVERY=1800\$|REDRAW_EVERY=0|" -e "s|^REDRAW_EVERY=1800[ #].*|REDRAW_EVERY=0   # repaint the same image every N seconds (0 = never: the screen only changes when the image does)|" "$D/config"
# The Sleep page (a full-screen picture, Wi-Fi off) is the leftmost page, before Markets. KDASH_SLEEP=0 leaves it out.
if [ "${KDASH_SLEEP:-1}" = 1 ] && grep -q '^SWIPE_PAGES=' "$D/config" && ! grep -q '^SWIPE_PAGES=[^#]*sleep' "$D/config"; then
  sed -i 's|^SWIPE_PAGES="\([^"]*\)"|SWIPE_PAGES="sleep \1"|' "$D/config" && echo "Added the Sleep page as the leftmost page."
fi
grep -q '^SLEEP_WIFI_OFF=' "$D/config" || echo "SLEEP_WIFI_OFF=1 # Sleep page: 1 = Wi-Fi off until you swipe away (pictures go in $D/sleep)" >> "$D/config"
grep -q '^PREFETCH_EVERY=' "$D/config" || echo "PREFETCH_EVERY=60  # seconds between refreshes of the other pages (for instant swipes)" >> "$D/config"
# Current CA certificates (Mozilla's list, as curl publishes it). The Kindle's own list is too old to
# check today's HTTPS certificates; with this file kdash checks them instead of skipping the check.
CA_URL=https://curl.se/ca/cacert.pem
if curl -fsSL -m 60 "$CA_URL" -o "$D/cacert.new" 2>/dev/null || curl -fsSLk -m 60 "$CA_URL" -o "$D/cacert.new" 2>/dev/null \
   || wget -q -T 60 --no-check-certificate -O "$D/cacert.new" "$CA_URL"; then
  grep -q 'BEGIN CERTIFICATE' "$D/cacert.new" && mv -f "$D/cacert.new" "$D/cacert.pem"
fi
rm -f "$D/cacert.new"
[ -s "$D/cacert.pem" ] || echo "Note: couldn't download $CA_URL; the dashboard will skip certificate checks."
get "$REPO/kindle/kindledash.conf" "$D/kindledash.conf"
get "$REPO/kindle/swipe.lua" "$D/swipe.lua"
get "$REPO/kindle/tailscale.sh" "$D/tailscale.sh"
get "$REPO/kindle/sleep-art.lua" "$D/sleep-art.lua"
mkdir -p "$D/sleep"
# KDASH_URL=<image link> points the Kindle at that link (e.g. the Cloudflare Worker) and checks every 15s.
if [ -n "$KDASH_URL" ]; then
  grep -q '^URL=' "$D/config" && sed -i "s|^URL=.*|URL=$KDASH_URL|" "$D/config" || echo "URL=$KDASH_URL" >> "$D/config"
  echo "Showing $KDASH_URL"
fi
# KDASH_KEY=<SHOW_KEY> lets swipes on the screen change the page.
if [ -n "$KDASH_KEY" ]; then
  grep -q '^SHOW_KEY=' "$D/config" && sed -i "s|^SHOW_KEY=.*|SHOW_KEY=$KDASH_KEY|" "$D/config" || echo "SHOW_KEY=$KDASH_KEY" >> "$D/config"
  echo "Swipe left or right on the screen to change page; hold 3 seconds to stop the dashboard."
fi
mntroot rw
cp -f "$D/kindledash.conf" /etc/upstart/kindledash.conf
mntroot ro
sh "$D/kdash" stop >/dev/null 2>&1 || true
sh "$D/kdash" start
# Report what the config (kept from before, or just updated) points at; blank means the Worker default.
U=$(sed -n 's/^URL=\([^ #]*\).*/\1/p' "$D/config" | tail -n 1)
echo "Installed. The Kindle now shows ${U:-the Cloudflare Worker} and redraws when it changes."
grep -q '^SHOW_KEY=[^ #]' "$D/config" && echo "Swipe and taps are on (SHOW_KEY is set)." || echo "Swipe, taps and the Worker's images need SHOW_KEY= in $D/config (or rerun with KDASH_KEY=)."
echo "Sleep page pictures: copy any JPG or PNG to $D/sleep/ (or: sh $D/kdash art add <https link>)"
echo "Stop:    sh $D/kdash stop"
echo "Status:  sh $D/kdash status"
echo "Redraw:  sh $D/kdash redraw"
echo "Remove:  sh $D/kdash uninstall"
