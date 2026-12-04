#!/bin/sh
# Install: curl -fsSL <raw url>/kindle/install.sh | sh
set -e
REPO=${KDASH_REPO:-https://raw.githubusercontent.com/jasonparkjiwon-hash/kindle-dash-images/main}
D=/mnt/us/kindledash
if grep -q androidboot.veritymode /proc/cmdline 2>/dev/null; then echo "This Kindle is rootless; can't add a boot job."; exit 1; fi
mkdir -p "$D/cache"
curl -fsSL "$REPO/kindle/kdash" -o "$D/kdash"
[ -f "$D/config" ] || curl -fsSL "$REPO/kindle/config" -o "$D/config"
curl -fsSL "$REPO/kindle/kindledash.conf" -o "$D/kindledash.conf"
mntroot rw
cp -f "$D/kindledash.conf" /etc/upstart/kindledash.conf
mntroot ro
sh "$D/kdash" stop >/dev/null 2>&1 || true
sh "$D/kdash" start
echo "Installed. Pages rotate every $(sed -n 's/^INTERVAL=\([0-9]*\).*/\1/p' "$D/config")s."
echo "Stop:    sh $D/kdash stop"
echo "Status:  sh $D/kdash status"
echo "Remove:  sh $D/kdash uninstall"
