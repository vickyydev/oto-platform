BUILD AGENT 1 (the engine), SCRUM-1170. Branch lane/ai-fill-engine-1170-20261204 in C:/oto-lanes/ai-fill-engine-1170-20261204, 10 commits on base c88c9156e, NOT pushed, NOT deployed. Ticket walked to In Progress. Production untouched. Staging only read (GET of the two parks' lists).

STATE IN ONE LINE: the engine is built and proved on the real model (the three messages, each in RU/EN/TH, fill everything, three runs identical, 3 to 9 seconds); the server routes, the deposit by park setting and the settings removal are done; of the 17 older check files, 11 are re-pinned and green, 5 are only moved to the new seam and still fail, 1 (ai-fill.check.ts) is untouched and does not load. Details below, nothing rounded up.

1. THE FIELD MAP
- C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/shared/beoFillFields.ts
- BEO_FILL_FIELDS: 31 one-value fields, each { key, part, label, kind (words|count|time|day|baht|choice), values?, max?, to (path in the proposal), ask (what the model is told) }.
- BEO_FILL_SECTIONS: 15 kinds of line { key, part, label, list? (packages|addOns|setMenus|setMenuSlots|posMenu|entertainment), to, ask }: package, add_on, charge, set_menu, set_choice, kids_food, adults_food, kids_drink, adults_drink, drink, setup_task, show, outside_show, moment, reminder.
- BEO_FILL_NOTE_BOXES: 6 (allergy, kitchen, cake, decoration, setup, team). BEO_FILL_TOTALS: kids_table, adults_table, menu, charges, final. BEO_FILL_NOT_FILLED: the 10 form fields AI Fill does not fill, each with why.
- Generated from it: beoFillAnswerSchema() (the enforced structure) and beoFillFieldsBrief() (the instruction's field list). The answer is { fields: {key: bare value}, at: [{key, line}], lines: [{section,id,name,qty,price,total,time,option,note,line}], notes: [{box,text,line}], totals: [{of,amount,line}], rest: [{line, kind: heading|greeting|repeat, of}] }.
- HARD LIMIT FOUND: the API refuses a large structure ("The compiled grammar is too large"). A {value, line} object per field (62 required values) was refused; flat fields (31) plus the separate `at` list pass. No optional keys and no union types are used (API limits 24 and 16), so "not said" is "" / -1 / not_said. A field added to the map must be tried against the API once; the check pins the count at 31.

2. THE MODEL AND HOW THE STRUCTURE IS ENFORCED
- apps/oto-app/server/lib/anthropic.ts `aiStructured`: model claude-opus-5-5 (the skill's current Opus; the app's old default claude-opus-5 is left for the other helpers), env ANTHROPIC_FILL_MODEL overrides.
- Structured outputs: output_config.format { type: "json_schema", schema } generated from the map; streamed (.stream().finalMessage()); stop_reason read.
- Lowest-variance settings this model offers: it takes no temperature/top-p and always thinks, so thinking adaptive and output_config.effort "low".
- Fast mode ON by default (speed: "fast" through beta.messages; ANTHROPIC_FILL_SPEED=standard turns it off). If the API refuses the fast request, the same request is asked once at standard speed. COST NOTE FOR THE OWNER: fast is twice the token price (a few cents per fill either way); it is what brings m1 from 22 s to 7 s.
- Prompt caching: system = [instruction, park's lists with cache_control ephemeral]; text and today's date are in the user message. Verified: cacheReadTokens 15,951 on a second fill at the same park.
- One retry: a cut answer (max_tokens) is asked again with 64,000 instead of 24,000; refusal, unreadable JSON and a thrown error are asked once more; twice failed = 502 with a plain message, nothing filled.
- DECISION, deviates from the skill's default: I did not enable the beta server-side refusal `fallbacks`; a refusal is retried once on the same model and then said plainly. Reason: one model so the same text gives the same fill.

3. THE REAL MODEL ON THE THREE MESSAGES (last runs, through the app's own aiStructured, names replaced, staging's real lists, today given as 6 September 2026)
- m1 (RU original, Robinson Chalong, 43 lines): everything placed, 0 lines not placed. child, age 6, date, start 17:00, 14 kids, 11 adults, adults' food Own; 17 dishes and drinks with count and the message's price each (11 matched to the POS menu by code, e.g. mini waffles 180 = Kids' Waffle RC-47 not Waffles 255, salmon pizza 560 = RC-27; 6 typed: fruit skewers on both tables, three juice decanters, lemonade decanter); bar lines carry the table (kids/adults); Make & Take = the park's list item, 14, total 1,400, at 18:00; 4 charges (entry adults 2,750, entry kids 7,700, table deposit 3,000, corkage 500); cake = family's, 19:20; deposit 3,000 paid 2026-08-31, typed (Chalong types deposits); tea note to Kitchen notes, water/credit arithmetic to team notes; totals 3,311 / 3,823 / 7,134 / 15,350 all equal the lines filled; final 16,734 shown, not compared. Seconds: 8.0, 8.5, 5.9 (EN 8.4, TH 8.5). Three runs identical; EN and TH translations give the identical fill. Standard speed measured earlier: 16 to 26 s.
- m2 (EN original, Central Floresta, 24 lines): everything placed. Package picked by its Saturday price 20,900 (Birthday package, Central Floresta), its set menu on with no choices; 10 kids, 4 adults, start 11:00, kids' food 11:45, drinks 11:45, T-Rex show as a typed activity at 12:30 "included in the package" (not on the list, not marked outside company), cake = park's, in the package, 13:00, notes (Dairy Queen, mix flavour), balloons to Decoration, "no pre-order for adults" to Kitchen notes (adults' food left not chosen), deposit: no amount, date 2026-09-05, POS branch so notice "The message says a deposit was paid on 5 September 2026: take it at the POS" and the line kept in the team note. Seconds: 3.5, 3.5, 3.4 (RU 6.0, TH 4.8). Three runs identical, RU/TH identical. At Robinson Chalong: "This branch does not offer Birthday Package 20,900", the line kept in otherLines, the rest filled the same (3.0 s).
- m3 (EN original, Robinson Chalong, 32 lines): everything placed. 6 kids (5 + 1 additional), 5 adults, start 17:00, 6 dishes (4 by POS code, chicken satay and fruit plate typed) and apple juice decanters typed for the kids' table (no prices in the message, none invented), Zombie game = the list's item at 4,000, 4 charges (5 x 432 = 2,160; +1 child 550; table 3,000; cake fee 500), cake = family's, final total 10,210, credit sentences to team notes. Seconds: 4.4, 4.2, 4.1 (RU 5.0, TH 4.9). Three runs identical, RU/TH identical.
- WHAT IS NOT PERFECT, honestly: (a) "three runs identical" was reached only after three rounds on the instruction; before that the values and lines were always identical but the count of team notes wobbled by one and one schedule line was sometimes unaccounted (now accounted in code). (b) Adults' food for m2 has no value that says "they order on the day": it is a Kitchen note and the mode stays not chosen. (c) The final total is shown but not compared (it nets a credit). (d) On staging today (December) a September date with no year resolves to 2027 and the paid deposit to 2026; my runs gave the model 6 September 2026 as today. (e) These seconds are the model call; the route adds the catalogue and till-menu reads.
- THE TEN INVENTED INBOX CHATS (docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats, real model, one run, 4 to 7 s each, compared with docs/qa/proof-2026-12-03/SCRUM-1131 summary): every time, show, cake, allergy and adults' menu in the field it had in all ten; C01, C05, C06, C07, C09 exactly as before (C09: the unanswered question still left out). Differences: C02, C03, C04, C08 no longer put redundant words on a moment ("blowing out candles", "pizza and french fries", "brought out", bar "until 17:00" now a kitchen note); C04's stray activity "Animator finishes 16:15" is gone; C03 show named "โชว์มายากล" instead of "มายากล"; C10 adults' mode not read (was "none" once in three before). Not rerun three times. Not committed as a check.

4. WHAT I DELETED (server)
- aiFill.ts 955 to 497 lines: the BEO parsing helper, BUILT_IN_BEO_PARSING_ADVICE/_OUTPUT_FORMAT, BEO_QUESTION_NOT_AGREED, BeoFillSchema and its zod helpers, resolveAiPrompt and every read of the five settings (rows stay stored, nothing of AI Fill or the event assistant reads them), inboxFillAnswer, beoParseUserMessage, beoTodayLine. Kept: the Events page's extract-event helper on its built-in text, parkClockAt, AI_SETTING_KEYS (the payroll clause reader still reads the stored model).
- beoCatalogueFill.ts 3303 to 2705 lines: catalogueForModel, both prompts' rules and formats, beoCatalogueSystemBlock, the required-shape exports, fillWithoutUnansweredQuestions, placedFromFill/placedKeyOf, the form-read half of detailsFromFill. Kept untouched: resolveCatalogueAnswer and every rule behind it.
- ai-routes.ts: the two parallel reads and the silent downgrade to the free-text preview. Both routes now answer the review only. "Load into Editor instead": the server no longer answers a free-text fill, so the simpler choice is that it DISAPPEARS (the review is the one way out).
- answerShapeOf was removed and put back (a check reads the activity row's counts).

5. WHAT AGENT 2 MUST DO (the contract is written in docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 19.9)
- Review: read `review.read` ({mode, seconds, lines[{n,text,placed,rest?,of?}]}) and open with "Everything in the message was placed" / "N lines were not placed" + "Put in notes" (point 6). Lines only exist for a pasted confirmation; a conversation lists none (my decision: chat talk is not all placed).
- Point 4 is NOT built: `proposal.extras[]` (name, quantity, unitPrice, total, line) is produced but nothing writes it. BLOCKER TO KNOW: the existing "Other extra" line exists only on a package that has a name_typed_per_party line, one per package, and no package on staging has one; a party with no package has no snapshot ("This party has no package, so it has no add-ons to change"). Writing "as many as needed" for a no-package party needs a storage decision.
- `proposal.totals[]` (differs flag), `proposal.depositRead` (send `typedDeposit: {amountThb, date}` in the approval body when `typed`; show `notice` otherwise), `proposal.packageNotOffered.words`, `proposal.parkNamed`, `menuLines[].audience` (not written by the approval yet), `entertainment[].chatTotal` (a paid show's own total: the approval still writes the list's price for one, so Make & Take would bill 100 not 1,400 until someone writes it).
- Send notInMenu lines by default (the approval already writes them when sent: typed name, count, price) instead of blocking on "Keep as a free line"; send `outsideCompany: true` only when the proposal says so (the approval now marks "Outside company" only then; an old client still sends it for every unlisted show).
- Remove the "Load into Editor instead" button and the free-text preview path (client code still expects body.fill.event etc.; parse-beo now answers { proposals, review } and needs eventId, 404 without; a failed read is 502/503 { message, reason }).
- Remove the settings screen's prompt, format and model editors (and GET /api/ai/available-models if nothing else uses it).
- Finish the older checks below; rebase (origin/main has moved since base c88c9156e).

6. RUNS AND COUNTS (local, TZ=UTC, embedded Postgres migrated twice for the DB ones; the scratch database is stopped)
- tests/beo-fill-engine.check.ts (new): 30 passed.
- ai-approve-deposit 9 passed (7 before, +2 for the typed deposit in both park settings on the database); beo-adults-own-menu 9; beo-fill-approve-places 13; beo-fill-corrections 18; beo-fill-followups 11; beo-fill-guests-socks 13; beo-fill-read-shapes 18; beo-fill-till-menu 15; fetch-from-chat 16; beo-fill-times 12 (19 before, 7 removed with the form read); beo-fill-wording 25 (26 before, 1 removed); beo-programme-readers 10.
- Not re-run after my changes but passed before the last edits and unaffected: fetch-from-chat-ui 12, beo-prefill-ui 14, ai-approve-deposit-ui 5.
- apps/api vitest --pool=forks: s1099-beo-ai-fill-places-review 17 passed (4 pins re-pinned, two of them merged into one), s660-beo-confirmation-review 9 passed, s1096-beo-programme-review 31 passed.
- STILL FAILING, only moved to the scripted reader: beo-fill-phase-b 3 of 10, beo-fill-questions 11 of 16, beo-inbox-fill 3 of 15, kitchen-adults stops at its third check, beo-catalogue-fill fails from its first check (and hung twice at 600 s on my machine; a 60 s run completed with 12 of 22 failing). tests/ai-fill.check.ts untouched, does not load (imports the removed prompts). All of these fail on assertions about the removed form read (two model calls, body.fill fields, saved advice, Load into Editor), not on the resolver. apps/api inbox-beo-confirmation, route-write-conformance and routes-guarded tests were not run.
- npm run check:ratchet: exit 0, 406 of 409.
- eslint --no-ignore --max-warnings=0 on the 6 new files: 0. Changed files against base: none worse except beo-fill-phase-b (17 to 18) and beo-fill-questions (6 to 7), both among the unfinished ones.
- The full set was not run once unpiped; hosted CI not run (nothing pushed). CI gained one step (the engine check).
- Checked: no original child's name and no key anywhere in the lane's diff.

7. COMMITS (oldest first)
0b42b5b7e feat(oto-app): read a party text once into the BEO's own fields
b4834f1c5 feat(oto-app): type a confirmed deposit on approval, by the park's rule
0bdcc6651 feat(oto-app): fill the BEO from the one read on both faces
e191ac44d test(oto-app): hold the fill engine with three confirmations in three languages
edfc2db39 test(oto-app): re-pin nine fill checks to the one read
7b4dde334 test(oto-app): hold the typed deposit in both park settings
545dbe597 test(oto-app): re-pin the times and wording checks to the one read
7564e9f8a test(api): re-pin the AI Fill text pins to the one read
b3cda7412 test(oto-app): script the reader in five fill checks still to re-pin
e073f0bc9 docs(progress): the one read's contract for the review and the approval

OTHER DECISIONS TAKEN (noted, not asked)
- The routes take the reader as a dependency (AiRouteDeps.fill); the older checks script it at the resolver's input shape, so the resolver, the question rule and the approval stay held as before. tests/fixtures/ai-fill/scripted.ts.
- A pasted text is a conversation when at least half its lines start with a name, from at most three speakers (so a single pasted "Team: ...?" turn keeps the question rule); many labels said once each ("Date:", "Cake:") are a confirmation.
- A deposit is typed only when the line is the team's (a pasted confirmation is); a family's own "I paid" in a chat is never typed. The approval's typed deposit follows the Save's guard (moved while open stays; never below what was paid by link or at the POS).
- A paid game or workshop is one show (list id, count, the text's own total, its time), not also a charge, to avoid billing it twice.
- Committed fixtures include staging's lists for the two parks (packages, set menus, entertainment, POS menu with prices; no customer data) and the nine messages with invented names. The repo is public: say if the price lists should be trimmed.

FILES
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/shared/beoFillFields.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/server/lib/beoFillEngine.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/server/lib/anthropic.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/server/ai-routes.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/server/lib/beoAiApprove.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/shared/beoAiFill.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/tests/beo-fill-engine.check.ts
C:/oto-lanes/ai-fill-engine-1170-20261204/apps/oto-app/tests/fixtures/ai-fill/ (messages, answers, expected, lists, fills.ts, summary.ts, scripted.ts)
C:/oto-lanes/ai-fill-engine-1170-20261204/docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md (section 19.9)
Scratch (real-model runs, scripts, logs; not in the repo): C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/b1