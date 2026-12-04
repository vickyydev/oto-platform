# Work order: finish AI Fill (SCRUM-1170)

4 December 2026. This hands a half-built piece of work to a fresh session. Read it whole before touching anything. Where it says "you", it means the session that takes over.

## 1. What this is and why

AI Fill is the box in the HR app's BEO where staff paste a party's text and get the BEO filled. On 4 December the operations lead reviewed the new BEO on staging: the screens are good, AI Fill is the main issue. With real final confirmation messages it missed information: the package was not filled, the adults' food pre-order was missing, the set menu's options to choose were offered only once. Managers still typed most of it by hand.

The owner's rulings (his words, 4 December):

- "When the staff paste it, it means that they have a confirmed information and now they just want to create an entry."
- "The other thing, reading the details from the messages, which will come from the inbox, unified inbox. So it should be strong enough to handle that logic as well. So there are two sides, two faces of the Data filling in this form."
- "we don't need the editable AI instruction settings. The AI fill feature box should be advanced enough to recognize what kind of format does the message has."
- Parties without a package (tickets, table reservation, cake fee, paid games): priced lines under add-ons and extras: "That seems fine."
- A dish or activity not on the branch's list: "our [BEO] already has the option for adding the dishes that are not on the menu? So just use that option and fill it up."
- Deposits: "For now the POS is not live, so just assume that it should be typed deposit until we go live, but it should be able to handle both."
- "Make sure they fill everything they are giving ... English, Russian, and you can also translate to Thai."
- "Don't waste too much in the testing. We already know what to do ... make it unbreakable. And remarkable." He also objected to over-engineering: no framework, no evaluation campaign.
- "execute the implementation", then (same day, to save usage) the work was paused and he asked for it to be handed over and finished: completed, tested, deployed to staging and verified.

So: ONE engine, TWO faces. A pasted confirmed message fills everything it gives. An inbox conversation fills only what was agreed (an offer the family never answered is left out). The box tells which it has by itself.

## 2. Where the work stands

**Done (stage 1, the engine), not on main, not on staging.** Ten commits on branch `lane/ai-fill-engine-1170-20261204` (head `174d08664`, pushed to origin), in the worktree `C:/oto-lanes/ai-fill-engine-1170-20261204` on this laptop. Its own full report is `docs/progress/plans/ai-fill-1170/ENGINE_STAGE_REPORT.md`: read it; it is the most important input you have. In short:

- The field map: `apps/oto-app/shared/beoFillFields.ts` (31 one-value fields, 15 kinds of line, 6 note boxes, totals, and the 10 form fields AI Fill does not fill, each with why). The model's enforced answer structure and the instruction's field list are generated from it.
- The engine: `apps/oto-app/server/lib/beoFillEngine.ts`; the model call `aiStructured` in `server/lib/anthropic.ts` (an enforced JSON structure, the branch's lists with ids sent in the cached part of the prompt, one retry on a cut or refused answer, 3 to 9 seconds a fill). An API limit was found: too large an enforced structure is refused, so the fields are flat and pinned at 31; a new field must be tried against the API once.
- Both routes answer the review only (one read instead of two); the saved prompt settings are no longer read; the typed deposit follows the branch's setting on approval.
- On the real model, the three confirmation messages in Russian, English and Thai filled everything they give, three runs identical. The ten invented inbox chats kept every value in its field, with five small wording differences listed in the report.
- The contract the next stage builds on is written in `docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md` section 19.9 (on the lane branch).

**Started and stopped (stage 2).** A second build stage ran for about ten minutes and was stopped. Its uncommitted edits are still in that worktree (9 files: `client/src/lib/beo-ai-review.ts`, `server/lib/beoAiApprove.ts`, a new `shared/beoPartyExtras.ts`, the part routes and bodies) and are also saved as the origin branch `wip/saved-20261204/ai-fill-engine-1170` (one commit on top of the lane's head). Nobody reviewed them: read them, keep what is right, redo what is not.

**Background:** `docs/progress/plans/ai-fill-1170/DIAGNOSIS.md` is the morning's read of the OLD AI Fill against the form: the 70 fields a manager can fill, which the old AI Fill could reach, the 14 places a value was lost unseen, the 28 kinds of line in the real messages and which had no home, and what staging's two branches offer (Robinson Chalong is offered only the two After School packages; the Birthday package at 16,900 weekday and 20,900 weekend is sold at Central Floresta only).

## 3. What is left to build (stage 2)

Everything in section 5 of the engine's report, which in plain words is:

1. **The review window** (`client/src/components/beo/beo-ai-review.tsx` and its reader): show every value the engine now proposes where a manager expects it, in the record's look. It opens with one line: "Everything in the message was placed" or "N lines were not placed", listing those lines with a "Put in notes" action (a pasted confirmation only; a conversation lists none). Show a total that differs from the lines it sums; never correct it silently.
2. **Parties without a package.** The engine produces `proposal.extras[]` (tickets, a ticket promotion, a table reservation, a cake service fee) and nothing writes them yet. Today the "Other extra" line exists only on a package that has a typed-name line, and a party with no package has no place for add-ons at all. Build the storage and the writer so that a party with no package holds as many priced extra lines as the message gives, shown under the Event's "Add-ons and extras" in the record, the older form and the papers where add-ons are shown, without changing what a party WITH a package does today. This is the one real design piece left: keep it small, say what you chose.
3. **A paid game or workshop** is one show from the branch's list with its count, the message's own total and its time. Today the approval writes the list's price for one, so a workshop for 14 children at 1,400 would bill 100: write the message's total.
4. **Dishes and activities not on the list** are sent by default through the existing not-on-the-menu line (typed name, count, price) and the typed activity; "Outside company" only when the proposal says so.
5. **The deposit:** send the typed deposit on approval where the branch types deposits; show the note where the POS takes them. Show "This branch does not offer ..." when the message names a package the branch does not sell.
6. **One way out:** remove "Load into Editor instead" and the free-text preview path on the client (the server no longer answers it).
7. **Remove the settings screen's prompt, format and model editors** (and the available-models route if nothing else uses it). The stored rows stay; nothing reads them.
8. **The older checks:** `beo-fill-phase-b`, `beo-fill-questions`, `beo-inbox-fill`, `kitchen-adults`, `beo-catalogue-fill` still fail on assertions about the removed two-read form path, and `tests/ai-fill.check.ts` does not load. Bring each in line with the one read, as strict as before, or remove an assertion only when the thing it held no longer exists, saying so in the commit.
9. **Rebase** on origin/main (it has moved since the lane's base `c88c9156e`; another team lands till and Inbox work all day).

Known and left as they are unless they turn out wrong on staging: a date with no year is its next occurrence on or after today (in December a September date is next year's); the final total is shown and not compared when it nets a credit; "the adults order on the day" is a kitchen note and the adults' food stays not chosen.

## 4. Then: one review pass, land, prove on staging

**Review once, as a second pair of eyes, before landing.** Look for a wrong fill a manager would not notice (kids' and adults' counts or lines swapped, a quantity taken for a price, a dish matched to the wrong list item, the package picked at a branch that does not sell it or at the wrong day's price, a deposit typed where the POS takes deposits); something lost (a line with no value and not listed as not placed, a cut answer half applied, Thai or Russian filling less than English); the inbox face filling an unanswered offer; "Approve and create" writing a value twice, not at all, or against a part route's rule (a paid line, a field the BEO already held); two fills of one party doubling its lines.

**Land** as `CONTRIBUTING.md` and `AGENTS.md` say: rebase, the checks once and unpiped, a normal push to main, staging deployed by name.

**Prove on staging** (the HR app, `oto-app-staging`), as the administrator, on invented parties "ZZ TEST AIFILL m1" and "m3" at Robinson Chalong and "m2" at Central Floresta on a Saturday, removed afterwards:

- paste each of the three messages from `apps/oto-app/tests/fixtures/ai-fill/messages/` in Russian, English and Thai (nine texts);
- for each: seconds from the button to the review; the review's top line; Approve and create; then the record: event, package (m2), kids' and adults' food with counts and prices, drinks, cake, programme, add-ons and extras (m1, m3), the deposit (typed at Robinson Chalong, the note at Central Floresta), notes; compared with the fixture's expected fill: expected, filled right, wrong, not placed;
- each original a second and third time on a fresh party: the same fill;
- two of the ten invented inbox chats (`docs/qa/proof-2026-12-03/SCRUM-1131/staging/`) through the inbox face: only what was agreed.

**Done means** all nine fill everything they give, the three runs agree, and the inbox chats still fill only what was agreed. If one does not, say exactly which values, fix it on the lane with a check, and go round once more.

## 5. Rules that are not negotiable

- **The three messages are real customers' confirmations.** The committed fixtures carry invented children's names ("ZZ TEST Misha", "ZZ TEST Leon", "ZZ TEST Sasha"). The originals are not in the repository and must never be: do not ask for them, do not paste a real child's name into the repository, Jira, a commit, a picture or a report.
- **The repository is public.** No secret, no setting value, no staff name, phone number, email or salary anywhere in it. Credentials only through `scripts/agent/env.mjs` `need('KEY')`; never print a value. The model key for trying the real model is read the same way, never written to a file in a worktree.
- **Staging takes real money and its chats reach real people.** In every proof: nothing paid, no payment link, nothing sent to anyone, nothing printed, never Close Day; only invented "ZZ TEST" parties; never change the park's own packages, menus, parties or settings.
- **Production is not part of this work.** Do not deploy, change or read it. The BEO redesign's release to the live app is a separate step the owner schedules.
- **Commits** follow `CONTRIBUTING.md`: `type(scope): summary`, bullet body, `Refs: SCRUM-1170`, and NO attribution lines of any kind. Never force-push main; never reset or clean a checkout you did not make; never commit `imports/`, `.env` or `services/`.
- **Checkouts:** `C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos` is a stale checkout used only to run the helper scripts (`node scripts/agent/jira.mjs ...`, `node scripts/agent/render.mjs ...`, with that folder as the working directory); never build or commit in it. Never remove a worktree with robocopy or `rm -rf` (use `git worktree remove`).
- **Jira** only through `scripts/agent/jira.mjs`. SCRUM-1170 goes to Deployed only with a staging picture attached and referenced, and only when the nine texts fill; otherwise Testing with what is missing. Never Done. Comments in plain words for a non-engineer.
- **Checks, lean:** the HR app's `npm run check:ratchet`; eslint with `--max-warnings=0` on changed files; the AI Fill, BEO and kitchen checks of `ci.yml`'s oto-app job with each step's own env, `TZ=UTC`, on an embedded Postgres (a dependency of `packages/db`; initdb `--encoding=UTF8 --locale=C`, `-c timezone=UTC`, database `otoapp_ci`, schema `otoapp`, `node script/migrate.mjs` twice); `apps/api`'s `*review*` tests that read the HR app (`vitest --pool=forks`). Run commands unpiped, so a failing exit code is seen.

## 6. What to report to the owner when it is on staging

In plain words, first the result: for the nine texts, how many expected values, how many filled right, wrong, not placed; whether three runs agree; the seconds per fill; then what was built for parties without a package; then anything that still does not fill, and what is left on staging. Two things for his decision, raised by the engine stage: the fast mode that brings a long message from about 22 seconds to about 7 costs twice the token price (a few cents a fill either way); and the committed fixtures include staging's price lists for the two branches (menu prices, no customer data) in a public repository.
