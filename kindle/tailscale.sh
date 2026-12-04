#!/bin/sh
# tailscale.sh: puts the Kindle on your tailnet so you can SSH to it from anywhere at a fixed 100.x address.
# Runs tailscaled in userspace mode (the Kindle kernel has no usable TUN). Incoming connections to the
# Tailscale address are handed to the Kindle's own SSH server (Jobman's), so you log in as before.
# Usage: sh /mnt/us/kindledash/tailscale.sh {setup <auth key>|start|stop|status|ip|remove}
D=/mnt/us/kindledash
T=$D/tailscale
LOG=/var/tmp/kdash.log
VERSION=${TS_VERSION:-1.106.4}
SOCK=/var/tmp/tailscaled.sock
log() { echo "$(date '+%m-%d %H:%M:%S') tailscale: $*" >> "$LOG"; }
ts() { "$T/tailscale" --socket="$SOCK" "$@"; }

install_bins() {
  [ -x "$T/tailscaled" ] && [ -x "$T/tailscale" ] && return 0
  mkdir -p "$T" && cd /var/tmp || return 1
  url="https://pkgs.tailscale.com/stable/tailscale_${VERSION}_arm.tgz"
  echo "Downloading Tailscale $VERSION (about 30 MB)..."
  curl -fsSL -m 300 -o ts.tgz "$url" 2>/dev/null || curl -fsSLk -m 300 -o ts.tgz "$url" || { echo "Download failed: $url"; return 1; }
  tar xzf ts.tgz && cp "tailscale_${VERSION}_arm/tailscale" "tailscale_${VERSION}_arm/tailscaled" "$T/" && rm -rf ts.tgz "tailscale_${VERSION}_arm"
  chmod +x "$T/tailscale" "$T/tailscaled" 2>/dev/null
  "$T/tailscale" version >/dev/null 2>&1 || { echo "The Tailscale binary won't run on this Kindle"; return 1; }
}

start() {
  [ -x "$T/tailscaled" ] || return 0
  pidof tailscaled >/dev/null 2>&1 || {
    nohup "$T/tailscaled" --tun=userspace-networking --statedir="$T/state" --socket="$SOCK" --port=41641 >/var/tmp/tailscaled.log 2>&1 &
    i=0; while [ $i -lt 20 ] && ! ts status >/dev/null 2>&1 && [ ! -S "$SOCK" ]; do sleep 1; i=$((i+1)); done
  }
  if [ -s "$T/auth.key" ]; then
    ts up --authkey="$(cat "$T/auth.key")" --hostname=kindle --accept-dns=false --timeout=60s && rm -f "$T/auth.key" && log "logged in as $(ts ip -4)"
  else
    ts up --hostname=kindle --accept-dns=false --timeout=30s >/dev/null 2>&1
  fi
  log "up at $(ts ip -4 2>/dev/null)"
}

stop() { ts down >/dev/null 2>&1; killall tailscaled 2>/dev/null; }

case "$1" in
  setup)
    [ -n "$2" ] || { echo "usage: sh $0 setup tskey-auth-..."; exit 1; }
    install_bins || exit 1
    printf '%s' "$2" > "$T/auth.key"
    start
    ip=$(ts ip -4 2>/dev/null)
    [ -n "$ip" ] && { echo "Done. The Kindle is on your tailnet at $ip (name: kindle). SSH to root@$ip with your usual password."; touch "$T/enabled"; } \
      || { echo "Couldn't log in; see /var/tmp/tailscaled.log"; exit 1; } ;;
  start) start ;;
  stop) stop; echo "stopped" ;;
  status) ts status ;;
  ip) ts ip -4 ;;
  remove) stop; rm -rf "$T"; echo "removed; also delete the 'kindle' machine in the Tailscale admin console" ;;
  *) echo "usage: sh $0 {setup <auth key>|start|stop|status|ip|remove}" ;;
esac
