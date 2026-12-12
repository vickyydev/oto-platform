# Combined release preparation, 11 December 2026

The candidate is `09576cd73a242b110eb2cf5b1c3331b9f0e7ea41`, on `lane/aa-launch-release-repair-20261211`. This is the application and box source to verify. The current main head contains the earlier application source and documentation. The owner asked Agent A to resume and prepare the combined release. G1, G2 and G3 remain separate.

## Release contents and repairs

The candidate combines [Agent A's tills, box and Radar changes](TILLS_STAGING_RESULTS_2026-12-11.md), [Agent B's guest tabs and wristband work](POS_SESSION_CHECKPOINT_2026-12-11.md), and seven [verified launch follow-ups](https://github.com/vickyydev/oto-platform/blob/e10df3299332d0733e54cf04f95907e5b5f9e574/docs/handover/POS_LAUNCH_FOLLOWUP_VERIFICATION_2026-12-11.md). The follow-ups cover paid-order complimentary socks, band print and play times, receipt durations, nanny hours, mobile Radar, nanny pickup and open Pad Thai carts.

- The guest-tab order declares its existing foreign-key parent in the schema test. There is no new migration.
- Guest-tab and free-socks clients use generated API responses. Endpoints are visible to the same contract checks as existing till routes.
- Route checks cover both literal multi-band settlement routes. The lookup route remains measured as read-only and accepts scan data in the request body.
- The analytics privacy check walks into the Customer Types aggregates. The one aggregate field name is allowed while personal fields still fail.
- The school group receipt assertion keeps the exact group quantity and price note and checks the newly approved admission duration.

Local checks passed for 99 API cases, 59 POS cases, 52 box cases, 36 receipt cases, 15 database schema cases and 10 API contract cases. The final route matcher passed all 60 route checks after its lint correction. API and POS typechecks and touched-file ESLint passed. [Exact hosted CI](https://github.com/vickyydev/oto-platform/actions/runs/48790742529)

The clean source archive is `C:/oto-lanes/codex-launch-defects-20261211/packages/box-agent/dist/oto-box-0.1.0-20261211-09576cd73.tgz`, 2,122,706 bytes. SHA-256 `dbdb27083b1e6865777e96d333a3fe2705e9f53e4b58cc59ba5efcfdce88541f`. The extracted runner passed six and seven simulated print jobs with outbound connections blocked. Physical verification remains for the Till 2 pilot.

## Release decision and sequence

1. Review full CI on the exact candidate. Check the combined staging rehearsal and verify the final API, web till and Radar on their named staging services under the parallel reservation rules. Keep exact revisions and screenshots in the handover.
2. When the park has closed and the owner gives G1 and G2 to Agent A, verify the production backup and the actual platform migration journal. The source includes 0160 station seats, 0161 receipt company details, 0162 guest tabs and 0163 guest-tab prep slips. Verify prerequisites and pending migrations before starting a deployment that can run pre-deploy writes. Keep new guest tabs limited to the park the owner approves.
3. Bring up the production API first and confirm health and the approved revision before rolling the POS and Radar. Any API recovery revision must be at least `c4c8598a7`. Release dependent Console and Launcher changes by name if included in the owner's approval. The verified production services have automatic deployment off. Read their live revisions again before any release.
4. Verify Today and Guest Overview in Radar, and verify the till startup and receipt/station paths with the approved post-close walkthrough. If the API or tills fail the release smoke check, pause dependent releases and inspect logs before selecting a forward-compatible recovery.
5. With G3, check the batch and checksum and install the matching archive on Till 2 first. Verify box revision, queue health, station connectivity and offline sync. Till 1 follows after one clean day. Existing park restrictions on real equipment and receipts apply.

Production HR already runs its joined branch at `5ac0def61b7654a14f6c1c5777f31a520e193f2c`. That branch is outside this candidate's ancestry. The joined version stays in place until a separately approved HR release carries it forward. The old-voucher data rehearsal stays separate. Radar's locked-session prompt remains a proposed follow-up.

## Production release, 11 December 2026

The owner confirmed closing and approved G1 for the API, tills and Radar, G2 for the configured platform database preparation, and G3 for Till 2 after cloud verification. The owner authorized the rollout with full CI still in progress after the local checks. The candidate also passed an isolated staging job `job-dcdvi5ff3r2c73ennllg` on the exact application source. This was approval for this release.

| Production service | Verified deployment on `09576cd73` |
| --- | --- |
| API | `dep-dcdvjvek1f9s73a2ming`, verified live before the tills, health 200 |
| Web till | `dep-dcdvmmd6e07s73ahhsa0`, live, public assets returned 200 |
| Static till | `dep-dcdvmm8u01pc73bs6t60`, live |
| Radar | `dep-dcdvmmegekts73brumu0`, live, public assets returned 200 and a signed-in Today figures read returned 200 |

A read-only production ledger check `job-dcdvnp2fngtc73b6t5h0` matched the expected file hash and journal timestamp for migrations 0160, 0161, 0162 and 0163 after the release. The production applications were all verified live by 20:36. The software smoke checks made no sales, charges or physical print requests.

Till 2's Pi passed the on-device SHA-256 check and switched only the box runtime. The existing box configuration, identity and local store were kept. The previous build `22a31b22b` remains available. The new build was active, registered and online, with zero outbox items. The approved release was installed after cloud verification. The printer failover timer was absent in the preflight and was left inactive. Router, network profiles, keepalived and printer bridges were outside the install. Till 1 remains on its previous release until Till 2 has had a clean day. No physical printing or failover attempt was made.

Production HR, Console and Launcher were outside today's named rollout. The configured production HR branch and the held old-voucher work retain their separate release paths. Full hosted CI remains tracked on the exact released source. [Release CI](https://github.com/vickyydev/oto-platform/actions/runs/48790742529)

The hosted CI run later failed the till browser stage. Its workspace tests, build, generated contract and migration checks passed. The first failing F&B test waited for the former capitalized pickup window and button labels. The next cases then hit the occupied disposable station. The same failure reproduced locally on the released code. Correcting the test locators and handing the test station back let the F&B scenario pass through lock, cash and pickup on that application source. The follow-up updates test fixtures only. [Original hosted run](https://github.com/vickyydev/oto-platform/actions/runs/48790742529)

The owner authorized Till 1 to join the same release that evening. At 20:55 Bangkok, both boxes reported 09576cd73, active, registered, online and with no outbox items. Keepalived was active on both. The Till 1 update switched the versioned box runtime and preserved its configuration, store, printer bridges and network profiles. The previous release 22a31b22b is retained. The printer failover timer remains inactive.

## Shared staging alignment, 12 December 2026

The owner requested shared staging be brought up to the production fixes while manual checking was underway. On 11 December the combined build passed in isolated staging and the production rollout used that build. The shared staging applications were still on earlier revisions.

At 07:46 Bangkok the staging API, both tills and Radar were live at `3d39fd83ace4746688fd529c41a4ba0c08e7d07c`. Compared with production `09576cd73a242b110eb2cf5b1c3331b9f0e7ea41`, the source difference consists of documentation and browser test files. The staging deploys were API `dep-dce9e949v7es73a9ateg`, web till `dep-dce9gq6q1p3s73dpf83g`, static till `dep-dce9gq59el5s739urej0`, and Radar `dep-dce9e95bedkc73ensn00`. The API's health check passed before the till rollout.

The served till assets include Add nanny and the pickup options. Radar Today returned 200 with a staging session. For 7–11 December, Floresta and Combined each returned four payment methods, ten ranked products and three recorded customer types. The checks used read requests for business data and signed out the test sessions. The owner kept control of the manual station checks.
