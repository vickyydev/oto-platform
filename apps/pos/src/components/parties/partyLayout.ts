/**
 * SCRUM-953 — the party page's button row (Message parent, Edit party,
 * Settle or Resume settlement, Cancel settlement, Add F&B, Take balance): the
 * prototype's one row, wrapping inside its column when it does not fit, as it
 * did not at 1440 or 1024 with a settlement open. A row that fits is as before.
 * SCRUM-1236 — as the design page draws it: its own full-width row under the
 * title, the buttons sharing the width, 8px apart.
 */
export const PARTY_ACTIONS_ROW = 'flex flex-wrap items-center gap-1.5 shrink-0 w-full max-w-full';

/**
 * SCRUM-1236 — one button of that row: 44px, 12px corners, 13px words, growing
 * to share the row (the main action a little more, `PARTY_MAIN_ACTION`).
 */
const ACTION_BASE = 'h-11 min-h-11 basis-auto rounded-[12px] px-3 gap-1.5 text-[13px]';
export const PARTY_ACTION = `${ACTION_BASE} grow font-semibold bg-card`;
export const PARTY_MAIN_ACTION = `${ACTION_BASE} grow-[1.45] font-bold`;

/** SCRUM-1236 — a card of the party page and its Edit form: white, 14px corners, 12px by 14px inside. */
export const PARTY_CARD = 'rounded-[14px] border bg-card shadow-none px-3.5 py-3';
