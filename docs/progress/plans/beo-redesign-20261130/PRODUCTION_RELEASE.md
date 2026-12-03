# The BEO redesign's production release (SCRUM-1086, gate G3)

3 December 2026. A read-only survey. Nothing on production was changed. Facts come from four
sources: Render's service and deploy lists, a comparison of the setting **names** on each
production service with its staging twin, and the code at `origin/main` `723038ce7`. Facts that
need a database read on production are marked "read at release time".

## What production runs today

| Service | Commit and branch | Live since (Bangkok) | Against main |
|---|---|---|---|
| `oto-app-production` (HR app) | `5a19e0803`, `release/manager-hr-access-20261202` | 2 Dec 13:17 | main `6cd1569d7` (26 Nov) plus 15 picked commits: signed documents (SCRUM-1057, SCRUM-1090), the password and directory fix, and **the manager HR access limit (SCRUM-1115), which is live** |
| `oto-api-production` (platform) | `5b9bf5b9a`, `lane/admin-recovery-production-20261125` | 25 Nov 13:25 | main `669e1c00f` (22 Nov) plus the administrator recovery fix |
| `oto-launcher-production` | `56dcca9bb`, `production/launcher-manager-password-20261201` | 1 Dec 17:00 | main `669e1c00f` plus the temporary password page |
| `oto-db-production` | Postgres 16 | | |

Every picked commit has a counterpart on main, so main loses nothing production has. Auto-deploy
is off. The HR app's release step runs `npm run db:migrate`, and the platform's runs
`pnpm db:migrate && pnpm db:platform-sync`. Production has no till, no Inbox and no box. Its
platform has no `PGW_ENV` (the code's default is the sandbox) and still uses the go-live
placeholder merchant details, so no payment link can be paid for real.

## What the release would carry

The HR app on staging and the platform on staging both run `2f03b1856`. Main after it holds tests
and documents only, so staging runs main's code today.

**HR app.** 191 commits past production's base: 158 BEO, 13 already live, 20 other.
- The offboarding confirmation (SCRUM-1091, 6 commits). Its branch
  `production/oto-app-offboarding-confirm` was prepared on 1 Dec and never deployed.
- Payroll: the approved incentive clause decisions (SCRUM-1075) and the booth voucher bonus
  (SCRUM-1076). Both show in Payroll. Payroll is not set up on production's data, and the bonus
  counts till receipts that production does not have.
- Face clock-in (SCRUM-1056, 4 commits). The code switches itself on only on the service named
  `oto-app-staging`, so it stays off on production.
- Repairs to main's checks (SCRUM-1082, SCRUM-1113): tests, and one fix that reads Bangkok's date
  when a last working day moves.
- Migrations: 0062 (booth bonus tables) and 0063 (face clock tables), then the BEO's 0064, 0065
  (the view the POS reads) and 0066; 0067 (the workshop booking roster, SCRUM-1120); and 0068 (the
  same view again: a dish on the kids' list and the adults' own list is two lines, each with its own
  count, both charged; SCRUM-1132, PART_ROUTES 25). 0062 to 0066 only add; 0068 replaces the view
  and changes no data.

**Platform.** 164 commits past production's base: 95 BEO, about 11 already live in another form,
and about 58 other. The other work is the band design (SCRUM-1109), the display camera
(SCRUM-1088), the gate (SCRUM-68, 1077, 1078), the POS drop-off (SCRUM-1069), Inbox bells and
access (SCRUM-1087, 1089), payment routing (SCRUM-709, 1082), payroll (SCRUM-1073, 1075, 1076),
retired shifts (SCRUM-1068) and the party fixes of 23 Nov, whose HR side has been live since
28 Nov. Each of these acts only through a till, a box, the Inbox or a live gateway, and production
has none of them. Read from the code, they stay dormant; that has not been run on production.
Migrations: 0139 to 0143 (Inbox checks, gate wording, the guest's language on a sale, the Inbox
bell table, band template toggles) and the BEO's 0144 (a deposit taken at the POS). All of them
only add, and 0143 also turns off the name and nanny-name toggles on band templates. The party
slip composer is 7 (SCRUM-1132: an adults' line of a dish the kids also have prints as its own
"adults only" line; a slip printed before is recomposed, not sent again).

**Launcher.** It has no BEO change and stays as it is.

**Settings.** The BEO needs no new environment setting on either service. Each park has two
settings to look at:
- the `beo_record_view` switch: off until an administrator turns it on (Event Settings, BEO
  record);
- the kitchen print names on each set menu: until they are filled, the kitchen print shows the set
  menu as before.

**What changes in every park at release, with the switch on or off** (PART_ROUTES 21.7 and 24.2):
- the Day-of view, Party Details, the side sheet's preview, the calendar preview and the Staff BEO
  read the one programme list: Party ends is a row, food and drinks at the same minute are one row,
  rows are hidden instead of deleted, and the Day-of header has no Activities line;
- every send to a family asks first, and important details are lightly coloured;
- AI Fill puts times and outside shows in their fields;
- the adults' menu is no longer copied from the kids' menu;
- the new Kitchen sheet;
- on a birthday or a private event, no screen types the deposit, Total Value or payment method,
  and New Event makes the party without them, but only at a park whose "The POS takes deposits
  here" is on (SCRUM-1137); off, every park's default, they are typed as before;
- the Events page's cards and totals show the platform's figures, marked "app estimate" where the
  platform gives none.

## What blocks it

**Settled by SCRUM-1137 (3 December; on main `8b133a3c7`, on staging and Deployed).** The owner
chose D2 (a): keep typing for now. Each park has
the setting "The POS takes deposits here" (Event Settings, beside "BEO record"; PART_ROUTES 24.2).
Its default is **off for every park, existing and new**: off, a manager types a party's deposit, its
date, the Total Value and the payment method in the BEO and on the Events page as before story H
part 2, every door of the server writes them, and nothing breaks for the sales team. On, story H as
built. On production the setting stays off until the POS is live there.

The survey below is kept as it was written, before the setting existed.

**After a release as it stands, nobody could record a party's deposit on production.** The code
confirms it: story H part 2 closes every door that typed a deposit on a birthday or a private
event, in every park, and no switch reopens them. One rule does this (`partyMoneyIsThePos`), and
five places apply it: the BEO's Save, the Billing write, the Events page's Save, Edit Event and
New Event. That leaves two ways to record a deposit:
- a paid payment link: production has no Inbox to post the link into a family's chat, and its
  gateway uses placeholder merchant details;
- "Take a deposit" at the POS: production has no till.

What a manager on production would see:
- **The older BEO form** (every park while the switch is off). Party Details shows the deposit
  read-only, under "Cash or bank deposit? Take it at the POS with "Take a deposit". It shows here
  after." The Billing section shows "Deposit Paid: ฿… · date" read-only with the same words.
  Request deposit is still offered, but there is no chat to send it to.
- **The record** (switch on). The Money part shows Deposit and Still to pay "from the POS ·
  read-only", the words "Take it at the POS with "Take a deposit" …", and the payment link.
- **The Events page.** Edit Event's Payment Details are read-only for a party. A typed figure is
  kept as it was, and the Save says it "was not changed".
- **The money figures with no sales.** The platform still quotes a party from the HR app's own data
  (the package at the day's price, extras and add-ons, minus the BEO's deposit). Deposit shows a
  deposit typed before the release ("recorded in the BEO"), and Still to pay shows the quote minus
  that deposit. Where the platform cannot quote (no package, an extra with no price, children with
  no adult), the cell gives the reason and never shows ฿0. A deposit paid after the release cannot
  be entered, so Still to pay would overstate what the family owes. Whether production's parties
  quote today: read at release time.

**The smallest fix (D2).** Add a per-park switch, "the POS takes deposits here", stored the same
way as `beo_record_view`:
- **Off (the default, production):** the typed deposit, Total Value, prepayment and payment method
  stay open as they are today, for managers, under the existing rules (SCRUM-840, SCRUM-1034), with
  today's words.
- **On (staging's Central Floresta):** story H as built.

The work: bring back the controls that commit `31cb8a61e` removed (the record's Money part, the
older form's Party Details and Billing section, and Edit Event's Payment Details) behind the
switch; read the switch at the five server doors; add one settings card; and add checks for both
states. That is one lane, about a day including its staging proof.

**Other parts that expect a live POS** (none of these blocks the release):
- The Events page's figures and the adults' preorder price come from the platform's quote, so the
  platform must be released the same night.
- The Programme on the POS, kitchen slips, the paid-line refusal and the additional-bill question
  need a till or a box, so nothing happens on production.
- "Add a dish" reads the platform's catalogue, which was loaded at go-live.

## Decisions needed

- **D1. How the release is cut.**
  - (a) Main at a named commit, with everything above riding along.
  - (b) A production branch that carries only the BEO. That means picking 211 commits onto two
    older bases, and 18 files are shared with the other work (`routes.ts`, `schema.ts`,
    `party-deposit.ts`, `party-plan.ts` and others). Both migrators skip any migration older than
    the last one applied, so the other work's migrations would have to ride along anyway. The
    result would be a second build that has never run anywhere.
  - **Recommended: (a).** That is an exception to "plain main never goes to production", made
    knowingly.
- **D2. Deposits while production has no till.** (a) Build the switch above first. (b) Release as
  built and record no deposits on production until a till goes live. **Recommended: (a).**
- **D3. What rides along with D1 (a):** the offboarding confirmation, the payroll clause decisions
  and booth bonus screens, and the dormant face clock and device work. **Recommended: yes.**
  SCRUM-1128 (a manager's own payslips) goes only if it has been ruled on and landed before the
  cut.
- **D4. The record switch on production.** Off at release, then turned on park by park on the
  owner's word. **Recommended: yes.**
- **D5. Story K's one-time move on production.** The same night, after the HR app, with the
  dry-run counts shown to the owner first. **Recommended: yes.**

## Steps

Before the night:
1. D2's switch (SCRUM-1137) is done: on main to `8b133a3c7`, off by default, proved on staging
   (`afd9e1e87`, `docs/qa/proof-2026-12-03/SCRUM-1137/staging/`), where it is on at Central Floresta
   only. Then put staging's HR app and platform on the cut commit and go through the BEO once on
   staging.
2. Read on production, read-only:
   - parties tonight and tomorrow at both parks;
   - whether a party quotes (one billing read);
   - the latest saved AI Fill format (BUILD_PLAN risk G);
   - the count of upcoming parties with a typed deposit;
   - the same dish on both lists (SCRUM-1132): `node older-parties.mjs print` and `print-snapshot`
     (`docs/qa/proof-2026-12-03/SCRUM-1132/staging/`) print the two read-only jobs, run with
     `set search_path to otoapp` on the live HR app's database. `parties_folded` and
     `parties_shared_name_only` are the parties whose food then reads, prints and is charged as two
     lines (the owner's ruling of 3 Dec); `settled_parties_folded_billed` must be 0 (a party settled
     at a POS whose next BEO Save would bill an adults' line on an additional bill; production has no
     till today, so it should read 0; otherwise each such party goes to the owner first) and
     `today_parties_shared` must be 0 at the deploy (after closing it is);
3. Take a managed export of the production database.

The night: after closing, with no party running. The hour is read on the night.

4. Deploy `oto-app-production` at the cut commit; its release step applies HR app migrations 0062
   to 0068. Check that `/api/status` answers 200, that a party's BEO and Day-of view open, and that
   the view publishes `programme`. The HR app goes first because the view goes out before the
   platform's readers (BUILD_PLAN 8.3). On staging SCRUM-1132 went the other way round (platform
   first, composer 7, then 0068), because staging's tills and box print slips and an older composer
   with 0068 would leave an adults' line off the slip while the bill charges it. Production has no
   till and no box, so nothing prints between steps 4 and 5 and the order stays as written; take
   `print-snapshot`'s fingerprints right before step 4 and right after step 5 and compare them
   (only the parties counted in step 2 may move).
5. Deploy `oto-api-production` at the same commit; its release step applies platform migrations
   0139 to 0144 and syncs roles. Check that `/ready` answers 200, that a party's billing read
   answers, that the Events page shows figures or "app estimate", and that the launcher signs in.
6. Run story K (K_RUNBOOK section 4): a dry run with its counts shown to the owner, the K2 list
   handed over privately, apply, verify that `partiesMissing` is 0, then a second dry run that
   moves 0.
7. Leave both switches off on production: the typed deposit stays open and the side sheet stays
   the default. On production the setting "The POS takes deposits here" stays off until the POS is
   live there.

The next day:
- look in the logs for the first ordinary BEO save and Day-of tick, as on 28 Nov;
- tell the birthday team what changed (the list above);
- turn `beo_record_view` on park by park when the owner says.

We deploy and check. The owner gives the go, picks the night and reads K's counts.

## Going back

- **HR app:** if K ran, run its `undo <run id>` first, then redeploy `oto-app-production` at
  `5a19e0803`.
- **Platform:** redeploy `oto-api-production` at `5b9bf5b9a`. The launcher is untouched.
- **What stays:** the migrations. Each one only adds, and the older builds ignore the new columns
  and tables. 0064 and 0066 mark every existing party's new-party steps as done, and 0143 turns the
  band toggles off. Before the night, start both older builds once on a migrated copy of the
  database (as on 28 Nov). Synced roles also stay. On the older build, a Day-of tick on a
  dish-time row saved after the release may read as unticked.
- **Restoring the database export:** loading it over the live database would discard the park's
  work since the export, so that is a separate decision.
