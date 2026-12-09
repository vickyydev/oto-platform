#!/usr/bin/env bash
# Restart the booth box when it stops answering its own health route.
#
# Two misses in a row, ten seconds apart, before a restart: one slow answer
# while the box writes a spin to the card is not a hang. A box somebody
# stopped on purpose is left alone; one systemd gave up on — too many
# crashes in a minute — is started again, or it would stay dark until the
# nightly reboot.
#
# What is an answer: a 200 (the box runs), or a 503 whose body names the
# store — the box is up and needs service, its television says so, and a
# restart cannot mend a card (the box tries its store again every minute by
# itself). A miss: no answer, or a 503 that does not name the store, which is
# a box still starting — ten seconds later, a start that lasts.
set -u

# --- The printer network's cable (SCRUM-1208) --------------------------------
# A till that started before the printer network's router was ready asked for
# an address, got none, and NetworkManager stopped asking, so no printer on
# that network was reached until somebody ran "nmcli con up printer-link". The
# installer sets that profile to keep asking; this is the second line behind
# it: when the cable printer-link is bound to has carrier and no IPv4 address
# for more than a minute, and NetworkManager is not in the middle of asking,
# the connection is brought up again, with one line in the log. Nothing is done
# on a box with no printer-link profile, no nmcli, or a profile bound to no
# interface; the Wi-Fi and every other connection are never touched.
printer_link_check() {
  command -v nmcli >/dev/null 2>&1 || return 0
  local state_dir="${OTO_WATCHDOG_STATE_DIR:-/run/oto-box-watchdog}"
  local sysfs="${OTO_SYSFS_NET:-/sys/class/net}"
  local stamp="$state_dir/printer-link-no-address"
  local iface carrier now since state
  iface="$(nmcli -g connection.interface-name connection show printer-link 2>/dev/null)" || return 0
  [ -n "$iface" ] || return 0
  carrier="$(cat "$sysfs/$iface/carrier" 2>/dev/null || echo 0)"
  if [ "$carrier" != "1" ] || [ -n "$(ip -4 -o addr show dev "$iface" scope global 2>/dev/null)" ]; then
    rm -f "$stamp"
    return 0
  fi
  now="$(date +%s)"
  mkdir -p "$state_dir" 2>/dev/null || return 0
  if [ ! -f "$stamp" ]; then
    printf '%s\n' "$now" >"$stamp"
    return 0
  fi
  since="$(cat "$stamp" 2>/dev/null || echo "$now")"
  case "$since" in '' | *[!0-9]*) since="$now" ;; esac
  [ $((now - since)) -ge 60 ] || return 0
  state="$(nmcli -g GENERAL.STATE connection show printer-link 2>/dev/null || true)"
  [ "$state" = "activating" ] && return 0
  printf '%s\n' "$now" >"$stamp"
  logger -t oto-box-watchdog "the printer cable ($iface) has had no address for over a minute; bringing printer-link up again"
  nmcli -w 0 connection up printer-link >/dev/null 2>&1 || true
}
printer_link_check

if systemctl is-failed --quiet oto-box.service; then
  logger -t oto-box-watchdog "the booth box had stopped after repeated failures; starting it again"
  systemctl reset-failed oto-box.service
  systemctl start oto-box.service
  exit 0
fi
systemctl is-active --quiet oto-box.service || exit 0
PORT="$(sed -n 's/^OTO_BOX_PORT=//p' /etc/oto-box/config 2>/dev/null)"
PORT="${PORT:-8780}"
NL=$'\n'
seen='no answer'
for attempt in 1 2; do
  # The body, then the status on a line of its own. Nothing when nothing
  # answered: curl fails (its reason goes to this unit's journal), and the
  # reply is dropped.
  reply="$(curl -sS --max-time 10 -w '\n%{http_code}' "http://127.0.0.1:${PORT}/kiosk/health")" || reply=''
  status="${reply##*"$NL"}"
  body="${reply%"$NL"*}"
  case "$status" in
    200) exit 0 ;;
    503)
      if printf '%s' "$body" | grep -Eq '"store"[[:space:]]*:[[:space:]]*"[a-z_]+"'; then exit 0; fi
      if printf '%s' "$body" | grep -q '"starting":true'; then seen='still starting'; else seen='HTTP 503'; fi
      ;;
    '') seen='no answer' ;;
    *) seen="HTTP ${status}" ;;
  esac
  [ "$attempt" -eq 1 ] && sleep 10
done
logger -t oto-box-watchdog "the booth box did not answer on 127.0.0.1:${PORT} twice (last: ${seen}); restarting it"
systemctl restart oto-box.service
