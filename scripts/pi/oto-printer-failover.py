"""Printer host routes on a counter box. Invoked by the three-second systemd timer."""
import concurrent.futures
import ipaddress
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

STATE = Path("/run/oto-printer-failover/state.json")
TABLE = "27135"
PRIORITY = "29135"
MARK = "0x4f544f"


class Unsafe(RuntimeError):
    """Leave the current path alone."""


class Busy(Unsafe):
    pass


def command(*args, allowed=(0,)):
    result = subprocess.run(args, text=True, capture_output=True, timeout=4, check=False)
    if result.returncode not in allowed:
        raise Unsafe(args[0] + " could not complete the check")
    return result.stdout.strip(), result.returncode


def profile_routes(text):
    """NetworkManager renders its route list in labelled or short form."""
    fields = re.findall(r"\{([^{}]+)\}", text) if "{" in text else re.split(r"[,;\n]", text)
    routes = {}
    for field in filter(str.strip, fields):
        if "ip =" in field or "ip=" in field:
            parts = dict(re.findall(r"([a-z]+)\s*=\s*([^,\s]+)", field))
            dst, gateway, metric = parts.get("ip"), parts.get("nh"), parts.get("mt")
        else:
            parts = field.split()
            dst, gateway = parts[0], parts[1] if len(parts) > 1 else None
            metric = parts[2] if len(parts) > 2 else None
        prefix = ipaddress.IPv4Network(dst, strict=True)
        if prefix.prefixlen != 32:
            continue
        host = str(prefix.network_address)
        via = str(ipaddress.IPv4Address(gateway)) if gateway and gateway != "0.0.0.0" else None
        entry = (via, int(metric) if metric is not None and int(metric) >= 0 else None)
        if host in routes and routes[host] != entry:
            raise Unsafe("two gateways for a printer")
        routes[host] = entry
    return routes


def check_idle(run):
    out, _ = run("ss", "-Htn", "state", "established", "( dport = :9100 )")
    if out:
        raise Busy("a print is being sent")


def change(run, *args):
    check_idle(run)
    run("ip", "-4", *args)


def read_json(run, *args):
    return json.loads(run("ip", "-j", "-4", *args)[0])


def saved_route(row):
    dst = str(ipaddress.IPv4Network(row["dst"], strict=True).network_address)
    if set(row) - {"dst", "gateway", "dev", "metric", "protocol", "scope", "prefsrc", "flags", "table"} or \
            set(row.get("flags", [])) - {"onlink"}:
        raise Unsafe("the printer host route has unsupported attributes")
    return {"dst": dst, "gateway": row.get("gateway"), "dev": row.get("dev"),
            "metric": row.get("metric", 0), "protocol": row.get("protocol", "boot"),
            "scope": row.get("scope"), "source": row.get("prefsrc"), "onlink": "onlink" in row.get("flags", [])}


def current(run, dst):
    rows = read_json(run, "route", "show", "table", "main", "exact", dst + "/32")
    return [saved_route(row) for row in rows]


def alter_main(run, route, add):
    """Refuse an unrelated or replaced route, including one with another metric."""
    now = current(run, route["dst"])
    if (add and now == [route]) or (not add and not now):
        return False
    if (add and now) or (not add and now != [route]):
        raise Unsafe("the printer route was changed elsewhere")
    args = [route["dst"] + "/32", *(["via", route["gateway"]] if route["gateway"] else []), "dev", route["dev"],
            "metric", str(route["metric"]), "proto", str(route["protocol"])]
    if route["scope"]:
        args += ["scope", route["scope"]]
    if route["source"]:
        args += ["src", route["source"]]
    if route["onlink"]:
        args.append("onlink")
    change(run, "route", "add" if add else "del", *args)
    return True


def rollback(run, state, save):
    undo = state.get("undo", [])
    while undo:
        add, route = undo[-1]
        actual = current(run, route["dst"])
        # A later owner's differing route wins; undo the unaffected entries.
        if not actual or actual == [route]:
            alter_main(run, route, add)
        undo.pop()
        save()


def switch(run, state, save, routes, restore, verify=None):
    # Write the inverse before each change. A failed command, busy printer or
    # service restart returns the previous path as soon as the printer is idle.
    check_idle(run)
    state["undo"] = []
    try:
        for route in routes:
            actual = current(run, route["dst"])
            if (restore and actual == [route]) or (not restore and not actual):
                continue
            if (restore and actual) or (not restore and actual != [route]):
                raise Unsafe("the printer route was changed elsewhere")
            state["undo"].append([not restore, route])
            save()
            alter_main(run, route, restore)
        if verify:
            verify()
    except (Unsafe, OSError, ValueError, subprocess.TimeoutExpired):
        rollback(run, state, save)
        raise
    state["undo"] = []
    if restore:
        state["withdrawn"] = {}
    else:
        state.setdefault("withdrawn", {}).update({row["dst"]: row for row in routes})
    save()


def probe_table(run, state, save, iface, routes, remove=False):
    """Only the watcher's marked ICMP can select this table. Normal traffic uses main."""
    if remove and not state.get("owns_probe"):
        return
    rules = read_json(run, "rule", "show")
    table_rows = [r for r in read_json(run, "route", "show", "table", "all") if str(r.get("table")) == TABLE]
    ours = state.get("probe", {})
    related = [r for r in rules if str(r.get("table")) == TABLE or str(r.get("priority")) == PRIORITY]
    if any(str(r.get("table")) != TABLE or str(r.get("priority")) != PRIORITY or
           str(r.get("fwmark")).lower() not in (MARK, str(int(MARK, 16))) or
           str(r.get("fwmask", "0xffffffff")).lower() not in ("0xffffffff", "4294967295") or
           str(r.get("ipproto")) not in ("icmp", "1") or r.get("src", "all") != "all" or
           r.get("not") or r.get("action", "lookup") not in ("lookup", "to_tbl")
           for r in related) or len(related) > 1:
        raise Unsafe("probe rule or table already in use")
    if (related or table_rows) and not state.get("owns_probe"):
        raise Unsafe("probe rule or table already in use")
    existing = {}
    for row in table_rows:
        dst = str(ipaddress.IPv4Network(row["dst"], strict=True))
        target = dst.removesuffix("/32")
        data = [row.get("gateway"), row.get("dev")]
        if not dst.endswith("/32") or ours.get(target) != data or row.get("protocol") != "static":
            raise Unsafe("an unrelated route uses the probe table")
        existing[target] = data
    wanted = {} if remove else {host: [via, iface] for host, via in routes.items()}
    if not state.get("owns_probe"):
        state["owns_probe"] = True
        save()
    for host, (via, dev) in existing.items():
        if wanted.get(host) != [via, dev]:
            change(run, "route", "del", host + "/32", *(["via", via] if via else []), "dev", dev, "table", TABLE, "proto", "static")
    for host, (via, dev) in wanted.items():
        if existing.get(host) != [via, dev]:
            state.setdefault("probe", {})[host] = [via, dev]
            save()
            change(run, "route", "add", host + "/32", *(["via", via, "onlink"] if via else []),
                   "dev", dev, "table", TABLE, "proto", "static")
    state["probe"] = wanted
    save()
    selector = ["priority", PRIORITY, "fwmark", MARK, "ipproto", "icmp", "table", TABLE]
    if remove:
        if related:
            change(run, "rule", "del", *selector)
        state.pop("owns_probe", None)
        save()
    elif not related:
        change(run, "rule", "add", *selector)


def path_answers(run, iface, routes):
    def witness(item):
        host, gateway = item
        actual = read_json(run, "route", "get", host, "mark", MARK, "ipproto", "icmp", "oif", iface)
        if len(actual) != 1 or str(actual[0].get("table")) != TABLE or \
                actual[0].get("gateway") != gateway or actual[0].get("dev") != iface:
            raise Unsafe("could not verify the wired probe path")
        return run("ping", "-n", "-q", "-c", "1", "-W", "1", "-I", iface, "-m", str(int(MARK, 16)), host, allowed=(0, 1))[1] == 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        return any(list(pool.map(witness, routes.items())))


def tick(run, state, save, now, restore=False):
    iface, result = run("nmcli", "-g", "connection.interface-name", "connection", "show", "printer-link", allowed=(0, 10))
    if result == 10 or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,15}", iface):
        if restore and state.get("withdrawn"):
            raise Unsafe("printer profile missing during restore")
        return
    connection = run("nmcli", "-g", "GENERAL.CONNECTION", "device", "show", iface)[0]
    link = read_json(run, "link", "show", "dev", iface)
    carrier_down = len(link) == 1 and link[0].get("operstate") == "DOWN" and "LOWER_UP" not in link[0].get("flags", [])
    if connection != "printer-link" and not (connection in ("", "--") and carrier_down):
        if restore and state.get("withdrawn"):
            raise Unsafe("printer interface now belongs to another connection")
        return
    configured = profile_routes(run("nmcli", "-g", "ipv4.routes", "connection", "show", "printer-link")[0])
    routes = {host: via for host, (via, _) in configured.items()}
    # A changed operator profile supersedes any older restore intent.
    def matches(row):
        item = configured.get(row["dst"])
        return item is not None and item[0] == row["gateway"] and row["dev"] == iface and (item[1] is None or item[1] == row["metric"])
    state["undo"] = [(add, r) for add, r in state.get("undo", []) if matches(r)]
    rollback(run, state, save)
    withdrawn = {}
    for host, route in state.get("withdrawn", {}).items():
        # A new explicit route installed by the operator supersedes our
        # old snapshot. The other printers may still be restored normally.
        if matches(route) and current(run, host) in ([], [route]):
            withdrawn[host] = route
    state["withdrawn"] = withdrawn
    fallback = state.get("fallback", bool(withdrawn))
    if restore or not routes:
        if withdrawn:
            switch(run, state, save, list(withdrawn.values()), True)
        probe_table(run, state, save, iface, routes, remove=True)
        state["fallback"] = False
        save()
        return
    try:
        if carrier_down:
            up = False  # The kernel can remove this interface's routes on carrier loss.
        else:
            probe_table(run, state, save, iface, routes)
            up = path_answers(run, iface, routes)
    except (Unsafe, OSError, ValueError, subprocess.TimeoutExpired):
        state.pop("since", None)
        state["misses"] = 0
        save()
        raise
    last = state.get("last", now)
    if now < last or now - last > 9:
        state.pop("since", None)
        state["misses"] = 0
    state["last"] = now
    if up:
        state["misses"] = 0
        state.setdefault("since", now)
    else:
        state.pop("since", None)
        state["misses"] = min(3, state.get("misses", 0) + 1)
    save()

    if fallback and up and now - state["since"] >= 60:
        switch(run, state, save, list(withdrawn.values()), True)
        state["fallback"] = False
        save()
        return

    eligible = []
    for host in routes:
        rows = current(run, host)
        if len(rows) == 1 and matches(rows[0]) and rows[0]["protocol"] == "static":
            eligible.append(rows[0])

    if not fallback and up:
        # Keep the last known routes even if carrier loss makes NM withdraw
        # them before our first miss. Only this profile can give them back.
        state["last_wire"] = {r["dst"]: r for r in eligible}
        save()
    if not fallback and state["misses"] < 3:
        return
    wifi = set()
    for line in run("nmcli", "-t", "-f", "DEVICE,TYPE,STATE", "device", "status")[0].splitlines():
        fields = line.rsplit(":", 2)
        if len(fields) == 3 and fields[1:] == ["wifi", "connected"]:
            wifi.add(fields[0])
    observed = {r["dst"]: r for r in eligible}
    for key, row in state.get("last_wire", {}).items():
        if matches(row) and not current(run, key):
            observed.setdefault(key, row)
    affected = {**withdrawn, **observed}

    def verify_wifi():
        for host in affected:
            path = read_json(run, "route", "get", host)
            if len(path) != 1 or path[0].get("dev") not in wifi:
                raise Unsafe("ordinary printer traffic has no Wi-Fi path")

    if not affected:
        return
    if not wifi:
        if fallback and withdrawn and not carrier_down:
            switch(run, state, save, list(withdrawn.values()), True)
            state["fallback"] = False
            save()
        return
    try:
        if eligible:
            # NM may reinstall the routes immediately on link-up. Keep Wi-Fi
            # selected until the full minute of successful wired probes.
            switch(run, state, save, eligible, False, verify_wifi)
        else:
            verify_wifi()
    except Unsafe:
        # When a previously working fallback drifts to some other interface,
        # give the recorded routes back if the wire is available and idle.
        if fallback and not carrier_down and not state.get("undo"):
            switch(run, state, save, list(withdrawn.values()), True)
            state["fallback"] = False
            save()
        raise
    state["withdrawn"] = affected
    state["fallback"] = True
    save()


def main():
    if sys.argv[1:] not in ([], ["--restore"]):
        sys.exit(2)
    restore = sys.argv[1:] == ["--restore"]
    STATE.parent.mkdir(mode=0o700, exist_ok=True)
    # The timer and a manual --restore may overlap. Neither may interleave
    # its journal and kernel operations with the other.
    import fcntl  # Linux Pi; unit rehearsals inject the complete command interface.
    lock = (STATE.parent / "lock").open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("Printer routes are being checked. Retry when the check finishes." if restore else 0)
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    previous = state.get("fallback", False)
    def save():
        temporary = STATE.with_suffix(".tmp")
        temporary.write_text(json.dumps(state))
        os.replace(temporary, STATE)
    try:
        tick(command, state, save, time.monotonic(), restore=restore)
        if previous != state.get("fallback", False):
            print("Printer routes switched to Wi-Fi." if state.get("fallback") else "Wired printer routes restored.")
    except Busy:
        if restore:
            sys.exit("A print is being sent. Retry restoring the routes when it finishes.")
        return
    except (Unsafe, OSError, ValueError, KeyError, subprocess.TimeoutExpired):
        # No addresses or device identifiers in the service journal.
        print("Printer route check deferred. The next timer will try again.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
