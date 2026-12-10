/**
 * Session timings — the single source of truth for how long a till may sit
 * untouched (S2-01a).
 *
 * These were in `mockApi.ts`, the module that holds the prototype's in-memory
 * fixtures, which meant a real security control lived in the file everything
 * else is being moved OFF. The prototype's two minutes locked a counter between two families
 * (the park's reception, 10 Dec 2026), so a till now sits one hour untouched
 * before it locks, with the last fifteen seconds spent warning. Staff lock it
 * themselves with the padlock when they step away.
 *
 * Reaching the end LOCKS the session, it does not end it: the account stays
 * signed in on the server, and the password unlocks the same session. That is
 * what lets a box unlock a till with no network later (S2-06).
 */
export const INACTIVITY_TIMEOUT_MS = 60 * 60_000;
export const INACTIVITY_WARNING_MS = 15_000;
