# Cashier, branch manager and owner recovery

On 4 December 2026, staging POS, Admin and API all served `753352af5dab8707d9e94ca770fa6a651d50d9e8`. This rehearsal used one isolated test till with a virtual controller and seven simulated device routes. The cashier took two simulated cash payments of 95.50 baht. Every screen and ledger entry was tied to that test park. The separate test park used to check manager scope took no sales.

| Check | Observed result |
| --- | --- |
| Cashier records first sale before close | Receipt ZAC-000001 for 95.50 baht. The virtual till confirmed its stop before the cashier signed close ZAC-EOD-000001. |
| Cashier is stopped after close | POS returned HTTP 409 and explained how to ask the manager or owner. The refused order had zero payment attempts, receipts and print jobs. The cashier's direct permission check returned HTTP 403. |
| Manager is limited to their park | A direct read in Admin displayed the branch-scope refusal on the separate test park. The manager's attempted write there returned HTTP 403. |
| Manager corrects the accidental close | Admin required a nonblank reason before enabling payments. The manager enabled payments from the native settings screen and saw the saved reason. |
| Cashier retries the same order | Receipt ZAC-000002 for 95.50 baht, with exactly one cash attempt. The owner found that receipt by number and amount in Admin's Payments recorded after close section. |
| Owner blocks further payments | Admin saved the owner's own reason. The virtual till confirmed the stop again. The signed close compared exactly before and after the late payment, and the audit query returned two entries linked to that signed close, with the manager enabling and the owner blocking. |

[Cashier refusal](cashier-late-payment-refusal.png) · [Other park access refusal](manager-wrong-park-refusal.png) · [Manager approval](manager-allows-payments.png) · [Owner finds the late receipt](owner-finds-late-receipt.png) · [Owner ends late trading](owner-blocks-payments.png) · [Ledger and audit receipt](close-recovery.json).

The cashier's payment and both Admin corrections ran through their native screens. Scoped requests prepared the fixture, triggered the signed close and verified denied operations and the audit ledger. Five print jobs completed on simulated devices. Both test parks, the station, the controller and seven devices were archived. Both temporary role assignments were removed, the two remaining unpaid test drafts were voided and all test sessions and the virtual controller were stopped. No display pairing credentials remained. [Cleanup receipt](cleanup.json).
