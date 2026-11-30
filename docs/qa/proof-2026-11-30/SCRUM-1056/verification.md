# Staff face clock staging checks

The trial is confined to `oto-app-staging`, the configured tenant and the configured registered tablet. In fixture mode only an employee whose test name begins with `ZZ TEST` can write a face punch. The standard kiosk remains available. An ordinary employee in comparison mode uses photo and phone to record attendance after a match.

Before the camera opens for attendance, the app reserves US$0.0208 for liveness and one lookup. Enrollment reserves US$0.025 for liveness, face count and quality checks, duplicate lookup, indexing and association. Failed and abandoned attempts retain their reservations. At most 4,000 combined face and user vectors fit the US$0.05 storage allowance. The app stops new AWS attempts when the next reservation would exceed the remaining monthly allowance. This ledger covers this integration's AWS usage. AWS billing reports account-wide charges separately. [Thailand AWS price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRekognition/current/ap-southeast-7/index.json)

The local review uses a new PostgreSQL 16 database, the production route code and simulated AWS and login responses. It verifies consent, personal identity, registered tablet scope, the original saved phone punch, no lookup after a failed liveness check, ambiguous match refusal, comparison without a time event, face clock-out and clock-in, attendance and presence readback, a repeated result after the five-minute capture window, cancellation and a fresh enrollment attempt from the same saved phone punch, local revocation after an AWS deletion error, and the last monthly reservation under concurrency.

A lost AWS indexing response keeps the enrollment pending and retains the external image ID for reconciliation. An administrator can retry a withdrawal with a known face ID. Actual tablet camera compatibility, real-person accuracy, spoof resistance and staff consent on site require a separate physical trial. The park's HR service in production uses its existing release.


## Staging evidence

The isolated staging browser saved the test employee's photo-and-phone punch, checked their consent and own HR password, and connected to the AWS camera screen. The camera displayed a generated test pattern. The tester stopped before the video challenge. An unfinished AWS result and a repeated result request both produced zero face punches. No staff face was used. [Staging verification and cleanup](staging-verification.json)

The broader HR test exposed a focus loop when an existing admin menu opened a dialog. The new camera dependency had upgraded the shared menu. Staging was rolled back while the app's original menu and slider versions were restored. A clean install passed all 19 admin screen checks, all nine handoff test programs, and all 49 focused attendance checks. The corrected staging build opened the real AWS camera screen again. [Saved punch](../../jira-comments/attachments/SCRUM-1056/20261130-verified-staging-attendance-saved.png) and [camera screen](../../jira-comments/attachments/SCRUM-1056/20261130-verified-staging-camera-ready.png).

Across the two staging runs, cleanup removed five synthetic attendance entries and five photos. The temporary logins were disabled, their sessions were closed and their platform audit entries were preserved. A separate read of the HR database and AWS returned zero trial punches, enrollments, attempts, devices, faces and users. The monthly ledger retained US$0.10 for four enrollment attempts.

The shared source branch contains the staging release `568e06c0d`. Both release runs passed all six jobs, including the registered-tablet attendance check. [Lane checks](https://github.com/vickyydev/oto-platform/actions/runs/46398467356) and [main checks](https://github.com/vickyydev/oto-platform/actions/runs/46404684477).

## Physical tablet trial proposed for approval

1. Choose one park-owned tablet at Central Floresta and two volunteers with working personal HR accounts. Set comparison mode for that tenant and that registered tablet. The official attendance entry continues to come from photo and phone during this trial.
2. Have each volunteer save an ordinary attendance entry, read the optional enrollment notice, confirm their own HR password and complete the live camera prompt. Check the person and the entry independently in HR.
3. On the next clock-in and clock-out, compare the displayed match with the person at the tablet. Record the number of correct matches, missed matches, wrong-person matches, retries and time to finish in the park's actual lighting. An uncertain or failed check must leave attendance available by phone.
4. Withdraw one enrollment in HR, confirm that the tablet no longer recognizes it and check that the saved attendance history remains. Review actual AWS use and the reservations before deciding whether to authorize attendance writes for staff.
