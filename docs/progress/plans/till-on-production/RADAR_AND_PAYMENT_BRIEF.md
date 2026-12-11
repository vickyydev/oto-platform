# Brief: Radar on production and the payment settings list (11 Dec 2026)

Owner's go (11 Dec): the tills sell on production today, QR payments on, and Radar must show the live day. Relayed questions never narrow it.

Research and writing only. Do not run anything against staging or production, do not read or print the VALUE of any setting or key (names only), do not change code. The lead session makes every production change.

## Part 1: Radar on production

Radar (`apps/radar`) runs on staging as a web service with these setting names: `DATABASE_URL`, `LAUNCHER_URL`, `LOG_RESPONSE_BODY`, `NODE_ENV`, `OTO_RADAR_MARKETING_API_KEY`, `PLATFORM_API_URL`, `RADAR_PUBLIC_ORIGIN`, `SPIN_WIN_REDEEM_KEY`, `TZ`. Nothing of it exists on production. Its address there will be `https://radar.otoplay.org`.

Write `docs/progress/plans/till-on-production/RADAR_PRODUCTION_RUNBOOK.md`:

1. What each setting is, which code reads it, and for each one whether production needs its own value, the same value as staging, or none. Which of them are keys that must be newly made for production, and which other service must hold the matching half.
2. Which database Radar uses and what it needs there: its own schema or tables, its migrations and how they are applied, and whether it can share the production platform database. What a first start on an empty production does.
3. Where its numbers come from: for every screen that shows sales, visits, vouchers or spins, the table or api route behind it. Say exactly which screens will show the tills' production sales on the first day with no further work, which need a job or a sync to run (name it, and how it is scheduled), and which read data that production will not have (the booth is not moving today).
4. What the production api, the launcher and the till must be told about Radar (setting names, allowed origins, the launcher tile).
5. A read-only proof list for the first day: requests or pages that show Radar is fed by a production sale, with the expected answer.
6. Open risks and everything you could not confirm.

## Part 2: payment settings on the production api

The production api lacks these names that staging has: `PGW_ENV`, `PGW_BACKEND_RETURN_URL`, `PGW_FRONTEND_RETURN_URL`, `PGW_MERCHANT_BRANCH_ID`, `PGW_QR_CHILD_MERCHANT_ID`, `PGW_CARD_CHILD_MERCHANT_ID`. Staging takes real money through the live gateway today.

Write `docs/progress/plans/till-on-production/PAYMENT_SETTINGS.md`:

1. Every setting the api reads for QR and card payments, tenders and the invoice number (start from `apps/api/src/env.ts` and follow each into the services): what it is, the start-up checks that refuse a bad combination in production (`assertProductionSafe` and the refinements in `env.ts`), and for each name: copy staging's value, or production needs its own (say what it must be, for example the production api's own address for the gateway's return message, the production branch's id, an empty or different invoice prefix).
2. Whether two systems (staging and production) can use the same live merchant at the same time, and what collides if they do: invoice numbers, the return message, reconciliation. What must be switched off on staging once production takes payments.
3. Which tenders must exist and be switched on in the database for QR and card to appear on the till, and how the till decides QR is available at a station (`payment_routing`, the child merchant ids, the branch id).
4. A one-baht proof: the exact steps on the till, what the api logs, what the gateway sends back, and how to see the sale was settled.
5. Open risks and everything you could not confirm.

## Rules

- The repository is public: no key values, no merchant ids, no addresses of the park's network, no people's names.
- Branch `codex/radar-payment-20261211`. Push after each part is finished. Commits per `CONTRIBUTING.md`, no attribution lines.
- Part 2 is needed first, by 08:30. Part 1 by 09:00.
- Work efficiently: read the code that answers the question, write the answer. Do not run test suites, do not wait on CI, do not open pull requests.
