# Central Floresta kitchen and bar print timing

8 December 2026 · Bangkok time · staging

The live PromptPay order PI1-000046 cost ฿1. The kitchen slip was queued at 18:35:40, the kitchen connection timed out, and Till 1 marked it printed at 18:37:08 on attempt two. The park confirmed the paper at 18:37. The earlier ฿350 wallet and ฿70 cash order PI1-000045 printed at 16:36:07 on attempt four.

Ten additional orders used ฿1 staging cash each. Kitchen and bar slips carried the order number and DO NOT PREPARE. Times below come from the staging print jobs for each receipt. “Printed” is the Pi’s recorded completion. The printer controllers expose cover, paper, cutter and online status. They do not show individual receipt or paper-ejection times in their status menu.

| # | Receipt | Items | Paid | Destination | Queued | Pi marked printed | Seconds from payment | Attempts | Result |
|---:|---|---|---|---|---|---|---:|---:|---|
| 1 | PI1-000047 | Waffles | 18:38:26 | kitchen | 18:38:26 | 18:42:08 | 221.5 | 5 | printed |
| 1 | PI1-000047 | Waffles | 18:38:26 | receipt | 18:38:26 | 18:38:29 | 3.0 | 1 | printed |
| 2 | PI2-000014 | Espresso | 18:38:42 | bar | 18:38:42 | 18:45:00 | 377.9 | 7 | printed |
| 2 | PI2-000014 | Espresso | 18:38:42 | receipt | 18:38:42 | 18:38:45 | 2.6 | 1 | printed |
| 3 | PI1-000048 | French fries + Honey lemon | 18:39:05 | bar | 18:39:05 | 18:45:05 | 360.5 | 7 | printed |
| 3 | PI1-000048 | French fries + Honey lemon | 18:39:05 | kitchen | 18:39:05 | 18:42:08 | 182.9 | 2 | printed |
| 3 | PI1-000048 | French fries + Honey lemon | 18:39:05 | receipt | 18:39:05 | 18:39:09 | 4.4 | 1 | printed |
| 4 | PI2-000015 | Chocolate croissant | 18:39:24 | kitchen | 18:39:24 | 18:42:06 | 162.1 | 4 | printed |
| 4 | PI2-000015 | Chocolate croissant | 18:39:24 | receipt | 18:39:24 | 18:39:30 | 5.7 | 1 | printed |
| 5 | PI1-000049 | Fresh watermelon juice | 18:39:52 | bar | 18:39:52 | 18:45:06 | 313.9 | 2 | printed |
| 5 | PI1-000049 | Fresh watermelon juice | 18:39:52 | receipt | 18:39:52 | 18:39:54 | 2.4 | 1 | printed |
| 6 | PI2-000016 | Pancakes + Iced latte | 18:40:10 | bar | 18:40:10 | 18:45:00 | 290.4 | 2 | printed |
| 6 | PI2-000016 | Pancakes + Iced latte | 18:40:10 | kitchen | 18:40:10 | 18:42:06 | 116.4 | 2 | printed |
| 6 | PI2-000016 | Pancakes + Iced latte | 18:40:10 | receipt | 18:40:10 | 18:40:15 | 4.9 | 1 | printed |
| 7 | PI1-000050 | Margherita | 18:40:35 | kitchen | 18:40:35 | 18:42:10 | 95.5 | 2 | printed |
| 7 | PI1-000050 | Margherita | 18:40:35 | receipt | 18:40:35 | 18:40:44 | 9.7 | 1 | printed |
| 8 | PI2-000017 | Hot chocolate | 18:40:54 | bar | 18:40:54 | 18:45:01 | 246.2 | 2 | printed |
| 8 | PI2-000017 | Hot chocolate | 18:40:54 | receipt | 18:40:54 | 18:40:59 | 4.9 | 1 | printed |
| 9 | PI1-000051 | Fish & chips + Earl grey | 18:41:21 | bar | 18:41:21 | 18:45:06 | 224.8 | 2 | printed |
| 9 | PI1-000051 | Fish & chips + Earl grey | 18:41:21 | kitchen | 18:41:21 | 18:42:10 | 48.8 | 2 | printed |
| 9 | PI1-000051 | Fish & chips + Earl grey | 18:41:21 | receipt | 18:41:21 | 18:41:24 | 2.9 | 1 | printed |
| 10 | PI2-000018 | Grilled chicken wrap + Coke zero | 18:41:38 | bar | 18:41:38 | 18:45:01 | 202.9 | 2 | printed |
| 10 | PI2-000018 | Grilled chicken wrap + Coke zero | 18:41:38 | kitchen | 18:41:38 | 18:43:04 | 85.6 | 2 | printed |
| 10 | PI2-000018 | Grilled chicken wrap + Coke zero | 18:41:38 | receipt | 18:41:38 | 18:41:40 | 1.3 | 1 | printed |

## Connection evidence

Both tills reached the status pages on the shared kitchen and bar printers during the test. Both reported paper present, covers closed, cutters clear and online at 18:39. Till 1 was observed waiting for a TCP connection to the kitchen printer. A connect timeout occurs before sale data is sent to that printer. The box retries a waiting job without another sale or payment. These observations do not identify a competing client.

## Full-price cash orders

| Pickup | Receipt | Order | Cash (THB) | Paid | Kitchen printed | Bar printed |
|---|---|---|---:|---|---|---|
| 721 | PI1-000052 | Spaghetti Bolognese + Fresh cold pressed orange juice | 610 | 18:48:11 | 18:48:15 | 18:51:05 |
| 722 | PI2-000019 | Mac & cheese + Hot chocolate | 350 | 18:48:33 | 18:48:35 | 18:51:00 |
| 723 | PI1-000053 | Fish & chips + Iced latte | 600 | 18:48:50 | 18:48:54 | 18:51:06 |
| 724 | PI2-000020 | French fries + Espresso | 290 | 18:49:07 | 18:49:10 | 18:51:00 |
| 725 | PI1-000054 | Hawaiian + Coke zero | 610 | 18:49:24 | 18:49:30 | 18:51:06 |

Both box services later restarted on release c245e7d4e, with empty local print queues. Both then reported the new release online to staging and the gate listener on Till 1 was listening. The five full-price sales predate the update. An isolated running-box test exercised a failed connection and timed the retry before one successful simulated print. The park saw the numbered kitchen slips.
