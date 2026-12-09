#!/usr/bin/env python3
# Test-rig bridge: one TCP port on loopback to one USB printer device node.
# One client at a time (the box sends one job at a time); everything the
# client sends is written to the printer in chunks, everything the printer
# answers is relayed back. Large jobs never break the connection.
#
# SCRUM-1208: a band printer in a fault (no bands) stays silent when the box
# asks its status (ESC ! ?), so the box could not see the fault and sent bands
# blind. When that question gets no answer from the printer, the bridge reads
# the USB printer status lines from the Linux driver (LPGETSTATUS, read-only)
# and answers for the printer: 0x04 when it reports paper empty, 0x80 when it
# raises its error line. A printer that is ready still gets no answer, exactly
# as before. Only for the band printers (a device name containing "band"),
# and only BEFORE a job: once band data has gone to the printer on a
# connection, the bridge asks the USB lines nothing more, so a band that is
# printing is never disturbed.
import array, fcntl, os, select, socket, sys, threading, time
port, dev = int(sys.argv[1]), sys.argv[2]
ANSWER_FOR_BAND = "band" in os.path.basename(dev)
STATUS_QUERY = b"\x1b!?"
LPGETSTATUS = 0x060b

def usb_fault_byte(fd):
    """The band printer's fault as the status byte the box expects, or None when the USB lines show no fault."""
    try:
        b = array.array("B", [0])
        fcntl.ioctl(fd, LPGETSTATUS, b, True)
        v = b[0]
    except Exception:
        return None
    if v & 0x20:
        return 0x04          # paper empty: no bands
    if not (v & 0x08):
        return 0x80          # the error line is raised
    return None

srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", port)); srv.listen(8)
print(f"bridge {port} -> {dev}" + (" (answers a silent band printer's status from USB)" if ANSWER_FOR_BAND else ""), flush=True)
while True:
    conn, _ = srv.accept()
    conn.settimeout(20)
    fd = None
    try:
        for attempt in range(50):
            try:
                fd = os.open(dev, os.O_RDWR); break
            except FileNotFoundError:
                print("printer not attached", flush=True); conn.close(); fd = None; break
            except OSError as e:
                if attempt == 49: print("device busy:", e, flush=True); conn.close(); fd = None; break
                time.sleep(0.1)
        if fd is None: continue
        stop = False
        heard = [0.0]
        def relay():
            while not stop:
                r, _, _ = select.select([fd], [], [], 0.2)
                if r:
                    try:
                        data = os.read(fd, 4096)
                        if data:
                            heard[0] = time.monotonic()
                            conn.sendall(data)
                    except OSError:
                        pass
        t = threading.Thread(target=relay, daemon=True); t.start()
        total = 0
        answered_for = 0
        job_started = False
        head = b""
        while True:
            try: chunk = conn.recv(65536)
            except socket.timeout: break
            if not chunk: break
            if len(head) < 400: head += chunk[:400-len(head)]
            asked = time.monotonic()
            view = memoryview(chunk)
            while len(view):
                n = os.write(fd, view[:4096]); view = view[n:]; total += n
            is_query = bytes(chunk) == STATUS_QUERY
            if not is_query: job_started = True
            if ANSWER_FOR_BAND and is_query and not job_started:
                time.sleep(0.25)
                if heard[0] < asked:
                    fault = usb_fault_byte(fd)
                    if fault is not None:
                        try:
                            conn.sendall(bytes([fault])); answered_for += 1
                        except OSError:
                            pass
        time.sleep(0.3)
        stop = True; t.join(1.0)
        note = f"; answered {answered_for} status question(s) from USB" if answered_for else ""
        print(f"job done: {total} bytes; preamble: " + repr(bytes(b for b in head if 32 <= b < 127 or b in (10,13))[:300]) + note, flush=True)
    except Exception as e:
        print("error:", e, flush=True)
    finally:
        try:
            if fd is not None: os.close(fd)
        except Exception: pass
        try: conn.close()
        except Exception: pass
