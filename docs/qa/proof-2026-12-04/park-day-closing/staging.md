# Park-day closing on staging, 4 December

The cashier and manager signed into the dedicated repair park on North and South. Both counters used virtual controllers. Both parks used in this replay are archived. The two temporary staff accounts are inactive and the test manager's second-park grant was removed. All fourteen simulated devices were retired after both controllers' queues drained.

| Ticket | Observed result on the deployed build |
| --- | --- |
| [SCRUM-1140](https://oto-suite-dev.atlassian.net/browse/SCRUM-1140?focusedCommentId=15769) | Both sign-ins opened the correct park. After switching parks and reloading, the manager's header, authenticated branch and selected counter agreed. Switching back returned the original signed drawer. |
| [SCRUM-1143](https://oto-suite-dev.atlassian.net/browse/SCRUM-1143?focusedCommentId=15770) | North retained the 6,000 baht count and cashier note on refresh. The other operator opened a blank draft. The separate park's 6,520 baht count and manager note stayed with that park. |
| [SCRUM-1164](https://oto-suite-dev.atlassian.net/browse/SCRUM-1164?focusedCommentId=15771) | South sold a 95 baht snack while North's report was open. North's expected cash updated and its entries survived. The server returned COUNTERS_STILL_TRADING while South was offline. Once it reconnected and both counters acknowledged, signing succeeded and the pending warning cleared. |
| [SCRUM-1165](https://oto-suite-dev.atlassian.net/browse/SCRUM-1165?focusedCommentId=15772) | The desktop cashier cancelled the warning and South could still sell. Deliberate confirmation stopped sales. The cashier received the correct park, date and manager instructions on a refused late payment. A manager also cancelled the confirmation at 390 px. |

Signed receipt Z4N-EOD-000001 on staging release 3836b159b177290f4bada5fdf9af8798308ea11c. Counted 6,095 baht less 6,000 float equals 95 cash. Variance zero.
