import { apiRequest, queryClient } from "@/lib/queryClient";
import { depositRequestKey } from "../beo-till-billing";
import { beoRecordReadKey, type RecordQuestion } from "./RecordContext";
import type { SendAsk } from "./SendToFamilyWindow";

/**
 * SCRUM-1095 (BEO redesign story C, C4; BUILD_PLAN.md 4.4 "Send the menu link sits beside the set
 * menu and asks 'Save first?' when the window has changes", "In ⋯: … reset the family's choices";
 * DESIGN.md 2.2 "Actions that reach another system … work from the saved BEO"): THE FAMILY'S MENU
 * LINK, SENT OR RESET FROM THE RECORD.
 *
 * Both act at once on the family's link (they write outside any window's Save), so they are called
 * only after the record's `beforeOutside` (RecordContext): with unsaved changes it asks "Save
 * first?" and saves, so the family never gets an old set menu. Both read the set menu the BEO has
 * SAVED (the record's newest read), never a window's draft. The same routes as today's editor and
 * Family links (`beo-event-editor.tsx` "Get Parent Link" and "Reset Selections",
 * `panes/FamilyPane.tsx` "Send the menu link"):
 *
 *   - `GET /api/beo/set-menu-selections/:eventId`: the family's link as it stands;
 *   - `POST /api/beo/set-menu-selections` `{ eventId, templateId }`: makes the link (none yet), or
 *     makes a new one for another set menu, which clears the choices the family sent and the set-menu
 *     dishes on the BEO (asked first here; today's "Get Parent Link" did it unasked);
 *   - `POST /api/beo/set-menu-selections/:eventId/reset`: clears the family's choices and the
 *     set-menu dishes, and gives the link a new address;
 *   - `POST /api/events/:eventId/beo/menu-link` `{ actionId }`: the assistant posts the link in the
 *     family's chat (one press, one post: the press's own id).
 */

interface MenuSelectionRead {
  templateId?: string | null;
  isSubmitted?: boolean | null;
}

interface SavedSetMenu {
  enabled: boolean;
  templateId: string | null;
}

/** The set menu the BEO has saved, from the record's newest read. */
export function savedSetMenuOf(eventId: string): SavedSetMenu {
  const read = queryClient.getQueryData<{ kitchenPlan?: { setMenuEnabled?: boolean | null; setMenuTemplateId?: string | null } | null }>(beoRecordReadKey(eventId));
  const plan = read?.kitchenPlan ?? null;
  return { enabled: !!plan?.setMenuEnabled, templateId: typeof plan?.setMenuTemplateId === "string" && plan.setMenuTemplateId ? plan.setMenuTemplateId : null };
}

async function selectionOf(eventId: string): Promise<MenuSelectionRead | null> {
  const res = await apiRequest("GET", `/api/beo/set-menu-selections/${encodeURIComponent(eventId)}`);
  const read: unknown = await res.json().catch(() => null);
  return read && typeof read === "object" && !Array.isArray(read) ? (read as MenuSelectionRead) : null;
}

export const NO_SET_MENU_SAVED = "This party has no set menu saved, so there is no menu link to send. Choose the set menu in Food & Drinks and save it first.";

/**
 * The family's menu link for the saved set menu, made when there is none; for another set menu,
 * asked first ("Send a new menu link?"). Answers false when the person chose not to. With no set
 * menu saved, a link the party already has is sent as it is (as Family links always did); with
 * neither, nothing is sent and the words say why.
 */
export async function linkForSavedSetMenu(eventId: string, ask: (q: RecordQuestion) => Promise<string | null>): Promise<boolean> {
  const saved = savedSetMenuOf(eventId);
  const selection = await selectionOf(eventId);
  if (!saved.enabled || !saved.templateId) {
    if (selection) return true;
    throw new Error(NO_SET_MENU_SAVED);
  }
  if (selection && selection.templateId === saved.templateId) return true;
  if (selection) {
    const answer = await ask({
      title: "Send a new menu link?",
      words: "The family's menu link is for another set menu. A new link replaces it: the choices they sent and the set-menu dishes on this BEO are cleared.",
      answers: [
        { id: "cancel", label: "Cancel" },
        // SCRUM-1116: the send itself is the window's (who receives it and the words, then Send).
        { id: "new", label: "Make a new link", primary: true },
      ],
    });
    if (answer !== "new") return false;
  }
  await apiRequest("POST", "/api/beo/set-menu-selections", { eventId, templateId: saved.templateId });
  // A link made again clears the set-menu dishes: the record reads the part as it now is, sent or not.
  void queryClient.invalidateQueries({ queryKey: beoRecordReadKey(eventId) });
  return true;
}

/**
 * SCRUM-1116 — NOTHING REACHES A FAMILY ON ONE CLICK: "Send the menu link" opens the window
 * (`SendToFamilyWindow`) once the link is ready (`linkForSavedSetMenu`); the window reads who
 * receives it and the exact words from the code that sends, and only its Send posts the link.
 */
export function menuLinkSendAsk(eventId: string): SendAsk {
  const path = `/api/events/${encodeURIComponent(eventId)}/beo/menu-link`;
  return { previewPath: `${path}/preview`, sendPath: path, fallback: "The menu link was not sent." };
}

/** After the window's press was answered: the record and the deposit request's read (it names the chat's state) read again. */
export function menuLinkAnswered(eventId: string): void {
  void queryClient.invalidateQueries({ queryKey: beoRecordReadKey(eventId) });
  void queryClient.invalidateQueries({ queryKey: depositRequestKey(eventId) });
}

/**
 * "Send the menu link": the assistant posts the family's link for the saved set menu in their chat.
 * Answers the words to show, or null when the person chose not to send. A refusal throws with the
 * server's words.
 */
export async function sendMenuLink(eventId: string, actionId: string, ask: (q: RecordQuestion) => Promise<string | null>): Promise<string | null> {
  if (!(await linkForSavedSetMenu(eventId, ask))) return null;
  try {
    await apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/beo/menu-link`, { actionId });
  } finally {
    // A new link may have cleared the set-menu dishes; the deposit request's read names the chat's state.
    void queryClient.invalidateQueries({ queryKey: beoRecordReadKey(eventId) });
    void queryClient.invalidateQueries({ queryKey: depositRequestKey(eventId) });
  }
  return "The menu link is in the family's chat.";
}

/**
 * "Reset the family's choices": asked first; clears the choices the family sent and the set-menu
 * dishes, and the link gets a new address (for the saved set menu, when the link was for another).
 * Answers the words to show, or null when the person chose not to.
 */
export async function resetFamilyChoices(eventId: string, ask: (q: RecordQuestion) => Promise<string | null>): Promise<string | null> {
  const answer = await ask({
    title: "Reset the family's choices?",
    words: "The choices the family sent and the set-menu dishes on this BEO are cleared, and the old menu link stops working. Send the new link when the set menu is ready.",
    answers: [
      { id: "cancel", label: "Cancel" },
      { id: "reset", label: "Reset the choices", primary: true },
    ],
  });
  if (answer !== "reset") return null;
  const saved = savedSetMenuOf(eventId);
  const selection = await selectionOf(eventId);
  if (!selection) return "The family has no menu link yet, so there is nothing to reset.";
  if (saved.templateId && selection.templateId !== saved.templateId) {
    await apiRequest("POST", "/api/beo/set-menu-selections", { eventId, templateId: saved.templateId });
  } else {
    await apiRequest("POST", `/api/beo/set-menu-selections/${encodeURIComponent(eventId)}/reset`);
  }
  await queryClient.invalidateQueries({ queryKey: beoRecordReadKey(eventId) });
  return "The family's choices are reset. Send the new menu link when the set menu is ready.";
}

/** The words of a refusal: the server's own (apiRequest's error), or what was said before sending. */
export function linkRefusalWords(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.trim() ? err.message.trim() : fallback;
}
