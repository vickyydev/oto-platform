# Prompt for a fresh Codex chat: the BEO redesign build of 1 December 2026

> **2 December 2026: this build is being run by the planner's own session, on the owner's word
> ("you can start working on it right now and execute till completion"). Do not start a second
> build from this file.** The plan, the order, the proofs and the rules below still apply as written;
> only production (gate G3) still waits for the owner's word, and the look at gate G1 is shown to
> him without stopping the work.

The owner pastes the block below into a new Codex chat that has no context. The plan itself is
`docs/handover/CODEX_WORK_ORDER_BEO_2026-12-01.md`.

```text
You are taking over a build on the OTO platform (repository vickyydev/oto-platform). You start with no context: everything you need is written down. I am the owner. Read first, then work.

AUTHORISATION (my own words, 1 December 2026): I approve the BEO redesign build in docs/handover/CODEX_WORK_ORDER_BEO_2026-12-01.md and hand it to you with full accountability for the result. You may run several agents and workflows in parallel, at most two build lanes at once, one lead agent and one worktree per lane. Relayed questions never narrow this go; the gates in the work order are where you stop for me.

START
1. The folder you start in (Desktop/Projects/oto-pos) is a stale copy. Do not build in it and never reset or clean it. Run "git -C C:/oto-lanes/closing-checklist-20261125 fetch origin", then make a fresh worktree under C:/oto-lanes/ from origin/main for each lane.
2. Read, in this order: AGENTS.md; docs/handover/CODEX_WORK_ORDER_BEO_2026-12-01.md (the work order); docs/progress/plans/beo-redesign-20261130/BUILD_PLAN.md (the plan: it wins where it is more specific); TRACEABILITY.md, MINIMAL_BRIEF.md, redesign/BRAND.md and the boards/ folder in the same plans folder; the newest blocks of docs/progress/STATUS.md.
3. Check section 1 of the work order against the real systems (git, "node scripts/agent/render.mjs status", Jira through scripts/agent/jira.mjs: SCRUM-1086 and its sub-tasks SCRUM-1092 to SCRUM-1105) and tell me in ten lines what you found.
4. Then start: story 0 (SCRUM-1092, the duplicate timeline rows in today's editor) first, then A (SCRUM-1093) alone, then two lanes as section 3 of the work order says.

THE WORK, one line each (the plan has the detail)
0. Today's BEO editor stops making duplicate timeline rows (quick relief for the sales team).
A. The BEO's data and saving one part at a time.
B. The new record page (direction C): full screen over the calendar, key facts on top, part list, read-only parts, money chips.
C. The edit windows, one Save each (Event, Food & Drinks, Notes).
D. The programme as one list without duplicates, with who runs each row and a note.
E. The adults' menu of their own, on the BEO and the POS.
F. The Staff BEO print in coloured blocks and the large-type Kitchen sheet (dish x count, no prices).
H. Deposits taken at the POS as party payments; the BEO only shows them.
G. AI Fill puts bar and show times in their own fields; an outside company's show becomes an activity.
I. The guided Steps (direction B) for a new party, and New Event.
K. Older parties and one-time data moves (staging; production only at gate G3).
Parked: J (needs its own demo and my approval), L (waits on Maria), M (waits on one Russian chat).

STOP AND ASK ME, one short message each, in plain words
- G1: after B and C are on staging, so Maria and I can look before the rest of the client work continues.
- G2: before the first staging release that changes what the POS reads or what money it takes (stories E and H).
- G3: before anything reaches the live HR app or the live platform.
- G4: anything the work order and the plan do not cover.

RULES THAT CANNOT BEND
- Staging takes real money. Money proofs in cash or transfer only. Never pay a payment link unless I do it myself. Never Close Day. Never void or refund a sale older than today. Never send a message to a guest from the staging Inbox.
- Production is read-only until G3. Plain main never goes to production: production releases are cherry-pick branches on what production runs, with health checks and a way back.
- Never print or write a secret's value, a phone number, an email, a salary, a contract or a child's photo. Invented "ZZ TEST" data in every proof; hide names in every picture.
- Commits as CONTRIBUTING.md says, with no attribution lines of any kind. Never force-push main, reset or clean. Never move a ticket to Done. "Deployed" needs a staging picture on the ticket.
- Keep the laptop responsive: check free memory before heavy jobs and keep about 3 GB spare.

REPORTING
One plain Jira comment per landing, a dated block at the top of docs/progress/STATUS.md, and a short message to me at each gate with the link, the question and your recommendation.
```
