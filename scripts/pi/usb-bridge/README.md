# USB printer link for a counter box

`oto-usb-bridge.py` is the link between the box and a USB band printer. The
box talks to printers over the network; this script listens on a local port
and passes each job through to the printer's USB device, and the printer's
replies back.

It is installed by hand at `/usr/local/bin/oto-usb-bridge.py` on a counter
box. It is not part of the box release: a new box release does not install or
update it.

## What it adds

Before each job the box asks the printer for its status. A silent band printer
never answers that question, so the box cannot tell a printer that is ready
from one that is not. For a band printer (a device name containing `band`) the
script answers for it from the USB status lines the Linux driver reports:
"no bands" when the printer reports paper empty, or the error state when it
raises its error line. A printer that is ready still gets no answer, as before.

It asks the USB status lines only before a job, never while a band prints:
once band data has gone to the printer on a connection, it asks nothing more.

## What it cannot see

An open cover. That printer reports nothing about it on any channel, so a job
sent with the cover open still reads as sent, not confirmed.
