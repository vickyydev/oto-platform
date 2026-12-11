# Prompt for a fresh Codex chat — the tills and the box, 11 December 2026

The owner pastes the block below into a new Codex chat that has no context. The plan itself is
`docs/handover/CODEX_WORK_ORDER_TILLS_2026-12-11.md`.

```text
You are taking over three fixes on the OTO platform (repository vickyydev/oto-platform). You start with no context: everything you need is written down. I am the owner. Read first, then work.

AUTHORISATION (my own words, 11 December 2026): I approve the work in docs/handover/CODEX_WORK_ORDER_TILLS_2026-12-11.md and I hand it to you with full accountability for the result. You may run several agents in parallel. Stop for my yes only at the gates in its section 8. The park is open and trading on this system: nothing you do may touch the park's tills, boxes or production until I say yes at a gate.

START
1. The folder you start in (Desktop/Projects/oto-pos) is a stale copy. Do not build in it and never reset or clean it. Run "git -C C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos fetch origin", then make one fresh worktree per stream from origin/main under C:/oto-lanes/ (for example C:/oto-lanes/codex-station-hold-20261211). Never use C:/oto-lanes/birthday-pos-20261209 or C:/oto-lanes/docs-checkpoint-20261211.
2. Read, in this order: AGENTS.md; docs/handover/CODEX_WORK_ORDER_TILLS_2026-12-11.md (the plan; it wins where it is more specific); the newest blocks of docs/progress/STATUS.md; docs/progress/plans/till-on-production/PLAN.md from the heading "11 December, 13:15" to the end; CONTRIBUTING.md. The private note C:/oto-data/golive/CODEX_PRIVATE_2026-12-11.md has the box access and the production tools; it is for the gates only.
3. Check section 1 of the work order against git, "node scripts/agent/render.mjs status" and the three tickets (scripts/agent/jira.mjs), and tell me in ten lines what you found, with anything that differs, and the three defaults D-A1, D-A2, D-A3 of section 2 in one line each.
4. Then build. Streams A, B and C side by side, one agent and one worktree each. Land on main one at a time, then deploy the changed staging services by name at the pushed commit and walk each change on staging.

THE WORK, one line each (the work order has the detail)
A. SCRUM-1253: one screen per till. A till in use is locked to that screen; another screen is refused and told who is on it; a manager or admin can take it over with a confirm step, recorded with both names; staff cannot. The till never drops its sale when it re-checks its station.
B. SCRUM-1254: the till never freezes on a network stall. Time limits on its requests that fail like a dropped network, loops that survive a lost answer, a clear "customer display not connected" state, Void and Resume shown with their reason instead of vanishing, a role given during the shift working without a reload.
C. SCRUM-1255: the box prints with one line per printer, so wristbands never hold a kitchen slip; receipts retried as fast as slips; the box asks for more work straight after it gets some. A Pi package ready for my yes.

STOP AND ASK ME, one short message each, in plain words
- G1: before any production api or till release (only after the park closes).
- G2: before any production database write.
- G3: before installing the box package on a park box (after closing, Till 2's box first).
- G4: anything the work order does not cover.

RULES THAT CANNOT BEND
- Production api never older than c4c8598a7 (four tills carry a printer job an older api cannot read).
- Staging takes real money. Cash only, only at the till station "ZZ TEST SCRUM-718 path". Never QR, card or a payment link. Never Close Day. Never void or refund a sale older than today's own test sales. Never send from the staging inbox. Never press F&B or Shop Charge on staging: it prints in the park's kitchen.
- Never touch the Pis' network set-up, the router, keepalived or the USB printer bridges. Never send anything to a printer.
- Never print or write a secret's value, a staff name or phone number, a LAN or Tailscale address in the repository, a commit or Jira (the repository is public).
- No attribution lines in commits. Commit format as CONTRIBUTING.md says. Never git stash. Never force-push, reset or clean. Never move a ticket to Done. "Deployed" needs a staging picture on the ticket.
- Do not wait for CI or run whole test suites: the tests of the files you change and their neighbours, typecheck and eslint of what you touched.

REPORTING
- The same turn as every push: a dated block at the top of docs/progress/STATUS.md, the resume note in docs/handover/CODEX_HANDOVER.md, and one short plain-words comment on the ticket. Name every ticket with its title.
- When a stream is done or stopped: what is done and proven, what is not and why, the decisions you made, and numbered questions with your recommendation first.

Begin with step 1.
```
