"""SCRUM-1235. Every networking and timing observation comes from the fake below."""
import copy
import importlib.util
import ipaddress
import json
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location("failover", ROOT / "scripts/pi/oto-printer-failover.py")
watch = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(watch)
HOSTS = [str(ipaddress.IPv4Address("192.0.2.1") + n) for n in range(9)]
VIA = "198.51.100.1"
IFACE = "zz-wire"


class Box:
    def __init__(self):
        self.profile = {h: (VIA if i % 2 else None) for i, h in enumerate(HOSTS)}
        self.main = {h: self.row(h, via) for h, via in self.profile.items()}
        self.original = copy.deepcopy(self.main)
        self.aux = {}
        self.rules = []
        self.up = True
        self.carrier = True
        self.active = "printer-link"
        self.wifi = True
        self.unmarked_iface = "zz-wifi"
        self.busy = False
        self.bad_path = False
        self.fail_remove = None
        self.writes = []
        self.pings = []
        self.state = {}
        self.disk = "{}"
        self.now = 0

    def row(self, host, via):
        row = dict(dst=host, dev=IFACE, protocol="static", metric=717, flags=[])
        if via:
            row["gateway"] = via
        else:
            row["scope"] = "link"
        return row

    def tick(self, *, restore=False):
        self.now += 3
        watch.tick(self.run, self.state, self.save, self.now, restore=restore)

    def save(self):
        self.disk = json.dumps(self.state)

    def run(self, *args, allowed=(0,)):
        if args[0] == "nmcli":
            if args[2] == "connection.interface-name":
                return IFACE, 0
            if args[2] == "GENERAL.CONNECTION":
                return self.active, 0
            if args[2] == "ipv4.routes":
                return ", ".join("{ ip = " + h + "/32, nh = " + (via or "0.0.0.0") + " }" for h, via in self.profile.items()), 0
            if args[1] == "-t":
                return ("zz-wifi:wifi:connected" if self.wifi else "zz-wifi:wifi:disconnected"), 0
        if args[0] == "ping":
            assert args[args.index("-m") + 1] == str(int(watch.MARK, 16))
            assert args[args.index("-I") + 1] == IFACE
            self.pings.append(args[-1])
            return "", 0 if self.up else 1
        if args[0] == "ss":
            assert args == ("ss", "-Htn", "state", "established", "( dport = :9100 )")
            return ("active print" if self.busy else ""), 0
        if args[:3] == ("ip", "-j", "-4"):
            fields = args[3:]
            if fields[0] == "link":
                rows = [{"operstate": "UP" if self.carrier else "DOWN", "flags": ["LOWER_UP"] if self.carrier else []}]
            elif fields[0] == "rule":
                rows = self.rules
            elif fields[1] == "get" and "mark" not in fields:
                host = fields[2]
                rows = [self.main.get(host, {"dev": self.unmarked_iface})]
            elif fields[1] == "get":
                host = fields[2]
                if not self.carrier:
                    raise AssertionError("no route lookup on confirmed carrier loss")
                rows = [dict(self.aux[host], table="main" if self.bad_path else int(watch.TABLE))]
            elif fields[-1] == "all":
                rows = [dict(row, table=int(watch.TABLE)) for row in self.aux.values()]
            else:
                assert fields[2:5] == ("table", "main", "exact")
                row = self.main.get(fields[-1].split("/")[0])
                rows = [row] if row else []
            return json.dumps(rows), 0
        if args[:2] == ("ip", "-4"):
            assert not self.busy, "mutated a route during a print"
            family, action, *fields = args[2:]
            assert action in ("add", "del")
            self.writes.append(tuple(args))
            if family == "rule":
                self.rules = [dict(priority=int(watch.PRIORITY), table=int(watch.TABLE), fwmark=watch.MARK, ipproto="icmp")] if action == "add" else []
                return "", 0
            assert family == "route"
            host = fields[0].split("/")[0]
            assert ipaddress.IPv4Network(fields[0]).prefixlen == 32
            target = self.aux if "table" in fields else self.main
            if self.fail_remove == host and target is self.main and action == "del":
                self.fail_remove = None
                raise watch.Unsafe("fake route failure")
            if action == "del":
                del target[host]
            else:
                via = fields[fields.index("via")+1] if "via" in fields else None
                row = self.row(host, via)
                if "metric" in fields:
                    row["metric"] = int(fields[fields.index("metric")+1])
                target[host] = row
            return "", 0
        raise AssertionError("unexpected tool: " + str(args))


class FailoverTest(unittest.TestCase):
    def setUp(self):
        # An accidental real system call is a test failure on every host.
        block = patch.object(subprocess, "run", side_effect=AssertionError("real process forbidden"))
        block.start()
        self.addCleanup(block.stop)
        self.box = Box()

    def test_fault_and_minute_of_wired_recovery_with_nine_routes(self):
        b = self.box
        b.tick()
        b.up = False
        b.tick(); b.tick()
        self.assertEqual(b.main, b.original)
        b.tick()
        self.assertEqual(b.main, {})
        b.bad_path = True
        b.up = True
        with self.assertRaises(watch.Unsafe):
            b.tick()
        self.assertEqual(b.main, {})
        b.bad_path = False
        for _ in range(20):
            b.tick()
        self.assertEqual(b.main, {})
        b.state = json.loads(b.disk)
        b.tick()
        self.assertEqual(b.main, b.original)
        self.assertEqual(set(b.pings), set(HOSTS))

    def test_local_cable_loss_and_network_manager_automatic_route_return(self):
        b = self.box
        b.tick()
        b.carrier = False
        b.active = "--"
        b.main.clear()
        for _ in range(3): b.tick()
        self.assertTrue(b.state["fallback"])
        b.main = copy.deepcopy(b.original)  # NM reinstates its profile on carrier
        b.carrier = True
        b.active = "printer-link"
        b.tick()
        self.assertEqual(b.main, {})
        for _ in range(20): b.tick()
        self.assertEqual(b.main, b.original)

    def test_active_print_blocks_changes_and_foreign_routes_are_preserved(self):
        b = self.box
        b.busy = True
        with self.assertRaises(watch.Busy): b.tick()
        self.assertFalse(b.writes)
        b.busy = False; b.tick()
        b.up = False; b.tick(); b.tick()
        b.busy = True
        with self.assertRaises(watch.Busy): b.tick()
        self.assertEqual(b.main, b.original)
        b.busy = False
        b.main[HOSTS[0]]["dev"] = "zz-other"
        b.tick()
        self.assertEqual(set(b.main), {HOSTS[0]})
        del b.profile[HOSTS[1]]
        b.tick(restore=True)
        self.assertEqual(b.main[HOSTS[0]]["dev"], "zz-other")
        self.assertNotIn(HOSTS[1], b.main)
        self.assertFalse(b.aux)
        self.assertFalse(b.rules)

    def test_off_path_probe_table_and_rule_collisions_stop_before_any_write(self):
        cases = [
            lambda b: b.rules.append(dict(priority=int(watch.PRIORITY), table=42)),
            lambda b: b.rules.append(dict(priority=11, table=int(watch.TABLE))),
            lambda b: b.aux.update({HOSTS[0]: b.original[HOSTS[0]]}),
        ]
        for setup in cases:
            b = Box(); setup(b)
            with self.assertRaises(watch.Unsafe): b.tick()
            self.assertFalse(b.writes)
            self.assertEqual(b.main, b.original)
        b = Box(); b.tick()
        b.rules.append(dict(priority=12, table=int(watch.TABLE)))
        b.up = False
        with self.assertRaises(watch.Unsafe): b.tick()
        self.assertEqual(b.main, b.original)

    def test_failed_partial_switch_rolls_back_and_restarts_safely(self):
        b = self.box
        b.tick(); b.up = False; b.tick(); b.tick()
        b.fail_remove = HOSTS[3]
        with self.assertRaises(watch.Unsafe): b.tick()
        self.assertEqual(b.main, b.original)
        self.assertFalse(b.state["undo"])
        b.tick()
        self.assertFalse(b.main)
        # Reboot the watcher halfway through a restore, after journalling
        # and adding the first printer. The previous Wi-Fi state wins first.
        first = b.state["withdrawn"][HOSTS[0]]
        b.state["undo"] = [[False, first]]
        b.save(); b.state = json.loads(b.disk)
        b.main[HOSTS[0]] = copy.deepcopy(b.original[HOSTS[0]])
        b.tick()
        self.assertFalse(b.main)

    def test_an_unmarked_vpn_path_rolls_back_the_wired_routes(self):
        b = self.box
        b.tick(); b.up = False; b.tick(); b.tick()
        b.unmarked_iface = "zz-vpn"
        with self.assertRaises(watch.Unsafe): b.tick()
        self.assertEqual(b.main, b.original)
        self.assertFalse(b.state.get("fallback"))
        b.unmarked_iface = "zz-wifi"
        b.tick()
        self.assertFalse(b.main)
        b.unmarked_iface = "zz-vpn"
        with self.assertRaises(watch.Unsafe): b.tick()
        self.assertEqual(b.main, b.original)

    def test_installer_selects_current_release_only_at_an_eligible_counter(self):
        installer = (ROOT / "scripts/pi/install.sh").read_text(encoding="utf-8")
        unit = (ROOT / "scripts/pi/oto-printer-failover.service").read_text(encoding="utf-8")
        timer = (ROOT / "scripts/pi/oto-printer-failover.timer").read_text(encoding="utf-8")
        self.assertIn('if [ "$PRINTER_DIRECT" -eq 0 ] && command -v nmcli >/dev/null && nmcli connection show printer-link >/dev/null 2>&1; then\n  systemctl enable --now oto-printer-failover.timer', installer)
        self.assertIn("ConditionPathExists=/opt/oto-box/current/pi/oto-printer-failover.py", unit)
        self.assertIn("ExecStart=/usr/bin/python3 /opt/oto-box/current/pi/oto-printer-failover.py", unit)
        self.assertIn("OnUnitActiveSec=3s", timer)

    def test_other_profile_and_no_wifi_leave_main_routes_alone(self):
        b = self.box
        b.active = "zz-other-wire"; b.up = False
        for _ in range(3): b.tick()
        self.assertFalse(b.writes)
        b.active = "printer-link"; b.wifi = False
        for _ in range(4): b.tick()
        self.assertEqual(b.main, b.original)

    def test_short_and_labelled_profile_routes_only_admit_ipv4_hosts(self):
        self.assertEqual(watch.profile_routes("192.0.2.2/32 198.51.100.1 77,192.0.2.4/32,192.0.2.0/24"),
                         {"192.0.2.2": (VIA, 77), "192.0.2.4": (None, None)})
        self.assertEqual(watch.profile_routes("{ ip = 192.0.2.8/32, nh = 0.0.0.0, mt = 100 }"),
                         {"192.0.2.8": (None, 100)})
        with self.assertRaises(ValueError):
            watch.profile_routes("zz-invalid/32")


if __name__ == "__main__":
    unittest.main()
