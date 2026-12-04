#!/bin/sh
# Install: curl -fsSL <raw url>/kindle/install.sh | sh
set -e
REPO=${KDASH_REPO:-https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main}
D=/mnt/us/kindledash
if grep -q androidboot.veritymode /proc/cmdline 2>/dev/null; then echo "This Kindle is rootless; can't add a boot job."; exit 1; fi
# Older Kindle certificate bundles can fail on GitHub's HTTPS, so fall back to -k, then wget.
get() { curl -fsSL "$1" -o "$2" 2>/dev/null || curl -fsSLk "$1" -o "$2" 2>/dev/null || wget -q --no-check-certificate -O "$2" "$1" || { echo "Download failed: $1"; exit 1; }; }
command -v curl >/dev/null 2>&1 || echo "Note: curl not found, using wget"
mkdir -p "$D/cache"
get "$REPO/kindle/kdash" "$D/kdash"
[ -f "$D/config" ] || get "$REPO/kindle/config" "$D/config"
get "$REPO/kindle/kindledash.conf" "$D/kindledash.conf"
mntroot rw
cp -f "$D/kindledash.conf" /etc/upstart/kindledash.conf
mntroot ro
sh "$D/kdash" stop >/dev/null 2>&1 || true
sh "$D/kdash" start
echo "Installed. Pages rotate every $(sed -n 's/^INTERVAL=\([0-9]*\).*/\1/p' "$D/config")s."
echo "Stop:    sh $D/kdash stop"
echo "Status:  sh $D/kdash status"
echo "Remove:  sh $D/kdash uninstall"
