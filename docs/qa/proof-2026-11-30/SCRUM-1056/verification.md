# Staff face clock staging checks

The trial is confined to `oto-app-staging`, the configured tenant and the configured registered tablet. In fixture mode only an employee whose test name begins with `ZZ TEST` can write a face punch. The standard kiosk remains available. An ordinary employee in comparison mode uses photo and phone to record attendance after a match.

A completed paid check reserves US$0.0208 for liveness and one lookup. Enrollment reserves US$0.025 for liveness, face count and quality checks, duplicate lookup, indexing and association. Failed and abandoned attempts retain their reservations. At most 4,000 combined face and user vectors fit the US$0.05 storage allowance. The app stops new AWS attempts when the next reservation would exceed the remaining monthly allowance. This ledger covers this integration's AWS usage. AWS billing reports account-wide charges separately. [Thailand AWS price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRekognition/current/ap-southeast-7/index.json)

The local review uses a new PostgreSQL 16 database, the production route code and simulated AWS and login responses. It verifies consent, personal identity, registered tablet scope, the original saved phone punch, no lookup after a failed liveness check, ambiguous match refusal, comparison without a time event, face clock-out and clock-in, attendance and presence readback, retry idempotency, local revocation after an AWS deletion error, and the last monthly reservation under concurrency.

A lost AWS indexing response keeps the enrollment pending and retains the external image ID for reconciliation. An administrator can retry a withdrawal with a known face ID. Actual tablet camera compatibility, real-person accuracy, spoof resistance and staff consent on site require a separate physical trial. The park's HR service in production uses its existing release.

