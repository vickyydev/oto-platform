import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, generateWhatsAppMessage, type ParentExperienceLanguage } from "@shared/localization";
import { NO_CONVERSATION_WORDS } from "@shared/partyDeposit";
import { pressRefused, refusalWords, usePressId } from "../../beo-till-billing";
import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { sendMenuLink as sendFamilyMenuLink } from "../familyLinks";
import { menuChoicesWordsOf, rsvpWordsOf, type PaneRead, type RsvpSummaryRead } from "../paneModel";

/**
 * SCRUM-1094 (B4; BUILD_PLAN.md 4.3, boards/C-Overview "FAMILY LINKS"): today's Parent Experience,
 * its behaviour unchanged, in the record's look: the family's menu choices, the message language,
 * the RSVP replies; "Copy the WhatsApp message" (the invitation with its RSVP link, logged as
 * today), "Send the menu link" (posted by the assistant in the family's chat, managers), the
 * parent portal link and the RSVP link (each made on first use, as today's Generate Link did).
 * The same reads and writes as `beo-parent-experience-module.tsx`, so the two never disagree.
 */

interface TokenData {
  token: string;
}

const tokenQuery = (eventId: string, kind: "parent-portal-token" | "guest-invite-token") => ({
  queryKey: ["/api/events", eventId, kind] as const,
  queryFn: async (): Promise<TokenData | null> => {
    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/${kind}`, { credentials: "include" });
    if (!res.ok) return null;
    return res.json();
  },
});

export function FamilyPane() {
  const { eventId, beo, reads, canEdit, toast, ask, beforeOutside } = useRecord();
  const party = beo as PaneRead;
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<ParentExperienceLanguage>("en");
  const [busy, setBusy] = useState<"whatsapp" | "menu" | "portal" | "rsvp" | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const press = usePressId();

  const portal = useQuery(tokenQuery(eventId, "parent-portal-token"));
  const guest = useQuery(tokenQuery(eventId, "guest-invite-token"));
  const rsvp = useQuery<RsvpSummaryRead>({
    queryKey: ["/api/events", eventId, "rsvp-summary"],
    queryFn: async () => {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/rsvp-summary`, { credentials: "include" });
      if (!res.ok) return { total: 0, attending: 0, declined: 0, maybe: 0, totalKids: 0, totalAdults: 0 };
      return res.json();
    },
  });
  const noChat = reads.deposit?.status === "ok" ? !reads.deposit.answer.hasConversation : !party.inboxConversationId;
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  /** The party's token of this kind, made on first use as today's "Generate Link" makes it. */
  const tokenOf = async (kind: "parent-portal-token" | "guest-invite-token"): Promise<string | null> => {
    const held = kind === "parent-portal-token" ? portal.data : guest.data;
    if (held?.token) return held.token;
    const res = await apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/${kind}`, {});
    const made = (await res.json()) as TokenData | null;
    await queryClient.invalidateQueries({ queryKey: ["/api/events", eventId, kind] });
    return made?.token ?? null;
  };

  const copy = async (words: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(words);
      return true;
    } catch {
      return false;
    }
  };

  const run = async (what: NonNullable<typeof busy>, act: () => Promise<string>, fallback: string) => {
    setBusy(what);
    setRefused(null);
    try {
      toast(await act());
    } catch (err) {
      setRefused(refusalWords(err, fallback));
    } finally {
      setBusy(null);
    }
  };

  const whatsapp = () =>
    run("whatsapp", async () => {
      const token = await tokenOf("guest-invite-token");
      if (!token) throw new Error("The RSVP link could not be made.");
      const message = generateWhatsAppMessage(language, (party.childName ?? "").trim() || (party.title ?? "").trim(), `${origin}/rsvp/${token}`);
      await apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/message-logs`, { channel: "whatsapp", language, renderedMessageText: message });
      return (await copy(message)) ? "Copied the WhatsApp message. Paste it in the family's chat." : "The message could not be copied on this device.";
    }, "The WhatsApp message could not be made.");

  const link = (what: "portal" | "rsvp") =>
    run(what, async () => {
      const token = await tokenOf(what === "portal" ? "parent-portal-token" : "guest-invite-token");
      if (!token) throw new Error("The link could not be made.");
      const url = `${origin}/${what === "portal" ? "parent" : "rsvp"}/${token}`;
      return (await copy(url)) ? `Copied the ${what === "portal" ? "parent portal" : "RSVP"} link.` : url;
    }, "The link could not be made.");

  // C4: the link works from the saved BEO ("Save first?" while a window holds changes), for the set
  // menu the BEO has saved: made when the party has none yet, asked first when it is for another
  // set menu (familyLinks.ts).
  const sendMenuLink = async () => {
    if (!(await beforeOutside({ kind: "send", what: "The menu link" }))) return;
    setBusy("menu");
    setRefused(null);
    try {
      const said = await sendFamilyMenuLink(eventId, press.take(), ask);
      press.spend();
      if (said) toast(said);
    } catch (err) {
      setRefused(refusalWords(err, "The menu link was not sent."));
      if (pressRefused(err)) press.spend();
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PartHeading part="family" />
      <div className="br-block" data-testid="beo-record-family-rows">
        <div className="br-rr">
          <span className="br-rl">Menu choices</span>
          <span className="br-val" data-testid="beo-record-family-menu">{menuChoicesWordsOf(party, reads.now)}</span>
        </div>
        <div className="br-rr">
          <label className="br-rl" htmlFor="beo-record-family-language">Message language</label>
          <span>
            <select id="beo-record-family-language" className="br-in br-select" value={language} onChange={(e) => setLanguage(e.target.value as ParentExperienceLanguage)} data-testid="beo-record-family-language">
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>{LANGUAGE_NAMES[lang]}</option>
              ))}
            </select>
          </span>
        </div>
        <div className="br-rr">
          <span className="br-rl">RSVP</span>
          <span className="br-val" data-testid="beo-record-family-rsvp">{rsvpWordsOf(rsvp.data)}</span>
        </div>
      </div>
      <div className="br-actions" style={{ marginTop: 16 }}>
        <button type="button" className="br-tb" onClick={() => void whatsapp()} disabled={busy !== null} data-testid="beo-record-family-whatsapp">Copy the WhatsApp message</button>
        {canEdit ? (
          <button type="button" className="br-tb" onClick={() => void sendMenuLink()} disabled={busy !== null || noChat} data-testid="beo-record-family-menu-link">Send the menu link</button>
        ) : null}
        <button type="button" className="br-tb" onClick={() => void link("portal")} disabled={busy !== null} data-testid="beo-record-family-portal">Parent portal link</button>
        <button type="button" className="br-tb" onClick={() => void link("rsvp")} disabled={busy !== null} data-testid="beo-record-family-rsvp-link">RSVP link</button>
      </div>
      {canEdit && noChat ? <p className="br-said">{NO_CONVERSATION_WORDS}</p> : null}
      {refused ? <p role="alert" className="br-refused" data-testid="beo-record-family-refused">{refused}</p> : null}
    </>
  );
}
