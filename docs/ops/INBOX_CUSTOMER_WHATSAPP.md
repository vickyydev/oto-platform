# Connect a park's customer WhatsApp number

Use the WhatsApp sender registered and approved for the park in its Twilio account. Each number belongs to one park. Registering a number with Twilio and connecting it to the OTO Inbox are separate steps.

1. Choose a credential reference using uppercase letters, numbers or underscores. Store the following variables in the API and dispatch worker’s secret configuration. Replace `<REF>` with that reference.

   | Variable | Value |
   | --- | --- |
   | `INBOX_TWILIO_CUSTOMER_ENABLED` | `true` |
   | `INBOX_TWILIO_PUBLIC_URL` | Public HTTPS origin of the API receiving provider callbacks |
   | `INBOX_TWILIO_CUSTOMER_SENDER_<REF>` | Registered sender number in international E.164 format |
   | `INBOX_TWILIO_ACCOUNT_SID_<REF>` | Owning Twilio account SID |
   | `INBOX_TWILIO_AUTH_TOKEN_<REF>` | Authentication token for the same account |
   | `INBOX_TWILIO_CHILD_CARE_CONTENT_SIDS_<REF>` | Comma-separated approved child-care utility Content SIDs for this sender, when using first contact or a follow-up outside the reply window |

   `INBOX_TWILIO_ENABLED` controls the development sandbox. Leave this switch off for customer operations.

2. Sign in to Inbox with operator-wide `inbox:channel:manage`. Open the account menu and choose **Customer WhatsApp**. Select the park, enter the sender display name and the configured credential reference, then choose **Connect sender**. Copy the webhook path from the confirmation. Repeating the same setup returns the existing path. If the number belongs to another park, the form explains why the connection was refused.
3. In Twilio, set the sender’s incoming-message webhook to the public API origin plus the returned path, using HTTP POST. That same URL receives delivery callbacks. The park can distinguish queued, sent, delivered and failed outbound messages in the conversation.
4. To use child-care templates, configure an approved branch-specific WhatsApp `follow_up` template in Inbox with its provider Content SID and include that SID in the sender allowlist. The family form asks for WhatsApp service messages about their child. Staff can open the guardian’s conversation for a supervised stay still in progress or booked for the current trading day. Editing the phone or channel clears the registration confirmation. A birthday contact can open from the party once the customer has messaged the park.

For counter access, grant both the relevant POS read permission at the park and Inbox reply access to the actual conversation. Opening a conversation sends no message. The cashier must choose a message or eligible template and send it in Inbox.

If the settings form reports that the park has no connected number, check the registered number in Twilio and the deployment settings for the exact credential reference entered in the form. Confirm the public HTTPS origin and restart the API with the configured values before trying again. For a restricted pilot, `INBOX_TWILIO_ALLOWED_NUMBERS_<REF>` limits both incoming and outgoing recipients.
