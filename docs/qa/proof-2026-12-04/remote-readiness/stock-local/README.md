# Returned shop basket after losing the last unit

The original build kept showing available stock in the losing cashier’s basket. With source `a2daff9137099987b537848fced1c8ddc8d6baff`, pressing Back in that same basket showed **Out of stock**. The cashier could remove the item. Both the shelf tile and the basket’s plus button prevented adding another unit. The guest saw “Please wait for the cashier before paying.”

Two cashiers with separately paired guest browsers tried to take cash for the same last water bottle on a fresh disposable park. One reception user and one administrator acting as cashier ran the exercise. The ledger recorded one ฿180 cash payment and one simulated receipt job. The losing sale returned a stock refusal with no payment attempts or print jobs. The branch finished with zero bottles.

On the original source, the assertion for Out of stock on returning to the basket failed. On the fixed source, the same Playwright scenario passed in 25.4 seconds. The HTTP status and financial readbacks are in the [receipt](receipt.json). See the [cashier’s retained basket](retained-basket.png) and the [guest screen](guest-wait.png). These are local browser results with a simulated printer.
