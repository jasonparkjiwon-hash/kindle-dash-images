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
# Keep an existing config, but replace the old rotating-pages one (it had PAGES=).
if [ -f "$D/config" ] && grep -q '^PAGES=' "$D/config"; then mv -f "$D/config" "$D/config.old"; echo "Old rotation config saved as $D/config.old"; fi
[ -f "$D/config" ] || get "$REPO/kindle/config" "$D/config"
# The old default STOP_GUI=0 left the home screen taking every touch, so swipes never arrived. Move it to auto.
grep -q "^STOP_GUI=0 *# 1 = stop the Kindle home screen" "$D/config" && sed -i "s|^STOP_GUI=0 .*|STOP_GUI=auto    # auto = stop the Kindle home screen while swipe is on; 1 = always; 0 = never|" "$D/config"
get "$REPO/kindle/kindledash.conf" "$D/kindledash.conf"
get "$REPO/kindle/swipe.lua" "$D/swipe.lua"
get "$REPO/kindle/tailscale.sh" "$D/tailscale.sh"
# KDASH_URL=<image link> points the Kindle at that link (e.g. the Cloudflare Worker) and checks every 15s.
if [ -n "$KDASH_URL" ]; then
  grep -q '^URL=' "$D/config" && sed -i "s|^URL=.*|URL=$KDASH_URL|" "$D/config" || echo "URL=$KDASH_URL" >> "$D/config"
  grep -q '^INTERVAL=' "$D/config" && sed -i "s|^INTERVAL=.*|INTERVAL=15|" "$D/config" || echo "INTERVAL=15" >> "$D/config"
  echo "Showing $KDASH_URL, checking every 15s"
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
# Report what the config (kept from before, or just updated) points at.
U=$(sed -n 's/^URL=\([^ #]*\).*/\1/p' "$D/config" | tail -n 1)
[ -n "$U" ] && echo "Installed. The Kindle now shows $U and redraws when it changes." || echo "Installed. The Kindle now shows current.png from the repo and redraws when it changes."
grep -q '^SHOW_KEY=[^ #]' "$D/config" && echo "Swipe is on (SHOW_KEY is set)." || { [ -n "$U" ] && echo "Swipe is off until SHOW_KEY= is set in $D/config (or rerun with KDASH_KEY=)."; }
echo "Stop:    sh $D/kdash stop"
echo "Status:  sh $D/kdash status"
echo "Redraw:  sh $D/kdash redraw"
echo "Remove:  sh $D/kdash uninstall"
