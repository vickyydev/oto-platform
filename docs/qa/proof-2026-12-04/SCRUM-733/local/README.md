# POS to Inbox on a disposable park database

**4 December 2026.** A seeded owner signed in at a test reception counter and followed the cashier's Drop-Off workflow. A fresh synthetic registration had one child and one guardian. A local test sender received a signed synthetic question using the normal inbound webhook. External requests were blocked on the application process. No message was sent to a provider.

The cashier tapped **Message** on the synthetic family's card. The platform accepted the park ID and registration ID and resolved the existing conversation. **Open conversation in Inbox** opened the actual Inbox in a second browser tab. It exchanged the handoff, selected the exact conversation returned by the resolver, and showed the guardian's question about the pickup desk. The original tab stayed on the Drop-Off board. This two-app test passed in 22.5 seconds. Both screens and all application routes ran locally.

- [Cashier's selected parent](733-local-resolved-parent.png)
- [Question received in that parent's Inbox conversation](733-local-received-guardian-message.png)

The source combination under test comprised POS `977b0a87a`, contextual resolution `46e502710`, and sender support `29a6ebf80`. The local integration revision was `626a3d66c6349baeb915d245d6d7368a47bdae41`.

Separate native POS cases checked both 1440 px and 390 px Messages bookmarks using real authenticated handoff issuance and exchange. A controlled media response checked that only a received customer image appeared, the Save button required a name, and cancelling made zero pickup writes.
