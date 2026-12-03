# SCRUM-1061 on staging, 3 December 2026: a code request that sends nothing says why

A set-up or password-reset request that sends no code now gets the reason from the api, and the
page shows it on the same step. This happens on the launcher's sign-in page and on the till's lock
screen. The phone step stays open, no code box appears, and the till says "Code sent by SMS…" only
after the api answers `{ ok: true }`.

## What ran

- **Landed on main:** `99c9f7ab0` (api), `8aa5fa1b6` (till), `4b90bc8d9` and `a021fc669`
  (launcher).
- **oto-api-staging:** `a021fc66` went live at 10:11 UTC (`dep-dc8ju5vlot8c73b10970`). Another
  lane then replaced it with `1f277506` (`dep-dc8k2a29lscs738ggra0`), which contains this work.
- **oto-launcher-staging:** `a021fc66`, live at 10:17 UTC (`dep-dc8k2tajnfac73e4de40`).
- **oto-pos-staging:** `a021fc66` (`dep-dc8k2ti9lscs738gibi0`), then replaced by `1f277506`
  (`dep-dc8k3n5g1s2s73a84uk0`).
- **oto-pos-web-staging:** `a021fc66` (`dep-dc8k2u6c6qcc73f972bg`), then replaced by `1f277506`
  (`dep-dc8k3k2mvg8c73a6j250`).

The browser run started at 10:31 UTC. By then every service it used was serving a commit that
contains `a021fc669`.

## How it was proved without texting anyone

- **Invented accounts** (`fixture.mjs create`, job `job-dc8k4d3rjlhs73fjas50`):
  - two operators, "ZZ TEST SCRUM-1061 refusals A" and "… B";
  - five accounts, all on numbers in the reserved fictional range +1 202 555 0170–0174.
  - A first attempt on 0140–0144 (`job-dc8k2veq1p3s738c538g`) stopped before writing anything,
    because one of those numbers already belonged to an older staging account. A read-only job
    (`job-dc8k3lei0phs73cupmdg`) found the 0170 block free.
- **Browser run** (`proof.mjs`):
  - Opened both public pages and asked for a code in eight cases each. Every case is a refusal,
    so no code was minted and nothing went to the SMS provider.
  - The browser aborted any other code request before it left. None was attempted (`blocked: []`).
- **Removal** (`fixture.mjs cleanup`, job `job-dc8ka58m7kps73dl5re0`):
  - Before deleting, it counted 0 verification codes and 0 sessions for those accounts.
  - It deleted 5 accounts, 2 operators and the 8 request counters of those numbers.
  - Afterwards it counted 0 of each.
- **The accepted case** (`{ ok: true }`, then "Code sent"): not requested on staging.
  - Staging sends real SMS, and no staging account sends to the development adapter.
  - That case and the provider failure (502) are proved by the api tests
    (`auth-enumeration`, `s1061-public-code-request`) and the client tests.

## Results: 16 of 16 passed (`results.json`)

In every case below:

- the page stayed on the phone step with "Send code" still there;
- the line in red was exactly the api's words;
- there was no code box, no "Code sent" line and no "I received my code" button.

| Case | Request | Answer | Words shown | Launcher | Till |
|---|---|---|---|---|---|
| No account | set-up | 404 `AUTH_NO_ACCOUNT` | We can't find an account for this number. Check the number, or ask your manager to add you. | pass | pass |
| No account | reset | 404 `AUTH_NO_ACCOUNT` | (same) | pass | pass |
| Active account | set-up | 409 `AUTH_ALREADY_SET_UP` | This number already has an account. Go back and sign in with your password. | pass | pass |
| Active, phone never confirmed, no staff record | reset | 409 `AUTH_PHONE_NOT_CONFIRMED` | We can't text a code to this number yet because it hasn't been confirmed. Ask your manager to reset your password. | pass | pass |
| Switched off | set-up | 403 `AUTH_ACCOUNT_OFF` | This account is switched off. Ask your manager. | pass | pass |
| Switched off | reset | 403 `AUTH_ACCOUNT_OFF` | (same) | pass | pass |
| Invited, never set up | reset | 409 `AUTH_NOT_SET_UP` | This account isn't set up yet. Use “Set up your account” first. | pass | pass |
| One number on two accounts | reset | 409 `AUTH_RESET_UNAVAILABLE` | We can't text a reset code to this number. Ask your manager to reset your password. | pass | pass |

## Pictures (each checked by eye; every number masked)

| File | What it shows |
|---|---|
| `p01-launcher-setup-no-account.png` | Launcher, set-up, a number with no account |
| `p02-launcher-reset-not-confirmed.png` | Launcher, reset, a phone never confirmed |
| `p03-launcher-reset-switched-off.png` | Launcher, reset, a switched-off account |
| `p04-till-reset-no-account.png` | Till lock screen, reset, a number with no account |
| `p05-till-setup-already-set-up.png` | Till lock screen, set-up, an account already set up |
| `p06-till-reset-not-set-up.png` | Till lock screen, reset, an invited account not yet set up |

**Masking.** The run masked the phone field in every picture. On the till, the field also repeats
the number underneath ("Stored as: +1…"), and the run did not mask that line. In the three till
pictures kept here, that line was painted over afterwards with `mask-stored-line.mjs`, and each
picture was checked again. `proof.mjs` now masks that line as well. The other ten pictures of the
run were not kept.
