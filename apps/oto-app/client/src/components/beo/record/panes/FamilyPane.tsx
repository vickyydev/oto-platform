import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, generateWhatsAppMessage, type ParentExperienceLanguage } from "@shared/localization";
import { NO_CONVERSATION_WORDS } from "@shared/partyDeposit";
import { refusalWords, usePressId } from "../../beo-till-billing";
import { CopyMessageWindow } from "../CopyMessageWindow";
import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { SendToFamilyWindow, type SendAsk } from "../SendToFamilyWindow";
import { linkForSavedSetMenu, menuLinkAnswered, menuLinkSendAsk } from "../familyLinks";
import { menuChoicesToneOf, menuChoicesWordsOf, rsvpToneOf, rsvpWordsOf, type PaneRead, type RsvpSummaryRead } from "../paneModel";
import { Chip } from "../Tone";

/**
 * SCRUM-1094 (B4; BUILD_PLAN.md 4.3, boards/C-Overview "FAMILY LINKS"): today's Parent Experience,
 * its behaviour unchanged, in the record's look: the family's menu choices, the message language,
 * the RSVP replies; "Copy the WhatsApp message" (the invitation with its RSVP link, logged as
 * today), "Send the menu link" (posted by the assistant in the family's chat, managers), the
 * parent portal link and the RSVP link (each made on first use, as today's Generate Link did).
 * The same reads and writes as `beo-parent-experience-module.tsx`, so the two never disagree.
 *
 * SCRUM-1116: the buttons say what they do. Under "Copy · nothing is sent": the WhatsApp message
 * (a window shows it in the chosen language before it is copied), the parent portal link and the
 * RSVP link (copied at once). Under "Send to the family's chat": the menu link, through the window
 * that shows who receives it and the exact words before anything is sent. The menu choices and the
 * RSVP replies are chips in their tones: in green, not in yet amber.
 */
export const FAMILY_LINK_WORDS = {
  copyGroup: "Copy · nothing is sent",
  sendGroup: "Send to the family's chat",
  whatsapp: "Copy the WhatsApp message",
  portal: "Copy the parent portal link",
  rsvp: "Copy the RSVP link",
  menuLink: "Send the menu link",
} as const;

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
  const [busy, setBusy] = useState<"portal" | "rsvp" | null>(null);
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
  const menuTone = menuChoicesToneOf(party);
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

  // "Copy the WhatsApp message": the window shows the message in the chosen language before it is
  // copied; the RSVP link it carries is made on first use, as today's button made it.
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [rsvpToken, setRsvpToken] = useState<string | null>(null);
  const [whatsappProblem, setWhatsappProblem] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const messageOf = (lang: ParentExperienceLanguage, token: string) =>
    generateWhatsAppMessage(lang, (party.childName ?? "").trim() || (party.title ?? "").trim(), `${origin}/rsvp/${token}`);
  const whatsappMessage = rsvpToken ? messageOf(language, rsvpToken) : null;

  const openWhatsapp = async () => {
    setRefused(null);
    setWhatsappProblem(null);
    setWhatsappOpen(true);
    try {
      const token = await tokenOf("guest-invite-token");
      if (!token) throw new Error("The RSVP link could not be made.");
      setRsvpToken(token);
    } catch (err) {
      setWhatsappProblem(refusalWords(err, "The WhatsApp message could not be made."));
    }
  };

  const copyWhatsapp = async () => {
    if (!rsvpToken) return;
    const message = messageOf(language, rsvpToken);
    setCopying(true);
    setWhatsappProblem(null);
    try {
      await apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/message-logs`, { channel: "whatsapp", language, renderedMessageText: message });
      if (await copy(message)) {
        setWhatsappOpen(false);
        toast("Copied the WhatsApp message. Paste it in the family's chat.");
      } else {
        setWhatsappProblem("The message could not be copied on this device. Select it above and copy it by hand.");
      }
    } catch (err) {
      setWhatsappProblem(refusalWords(err, "The WhatsApp message could not be made."));
    } finally {
      setCopying(false);
    }
  };

  const link = (what: "portal" | "rsvp") =>
    run(what, async () => {
      const token = await tokenOf(what === "portal" ? "parent-portal-token" : "guest-invite-token");
      if (!token) throw new Error("The link could not be made.");
      const url = `${origin}/${what === "portal" ? "parent" : "rsvp"}/${token}`;
      return (await copy(url)) ? `Copied the ${what === "portal" ? "parent portal" : "RSVP"} link.` : url;
    }, "The link could not be made.");

  // "Send the menu link". C4: the link works from the saved BEO ("Save first?" while a window holds
  // changes), for the set menu the BEO has saved: made when the party has none yet, asked first when
  // it is for another set menu (familyLinks.ts). Then the window reads who receives it and the exact
  // words; only its Send posts it. The button stays as it is while the link is got ready (a second
  // press meanwhile does nothing), so it keeps the focus the window gives back when it closes.
  const [sendAsk, setSendAsk] = useState<SendAsk | null>(null);
  const preparing = useRef(false);
  const openMenuLink = async () => {
    if (preparing.current) return;
    preparing.current = true;
    try {
      if (!(await beforeOutside({ kind: "send", what: "The menu link" }))) return;
      setRefused(null);
      if (!(await linkForSavedSetMenu(eventId, ask))) return;
      setSendAsk(menuLinkSendAsk(eventId));
    } catch (err) {
      setRefused(refusalWords(err, "The menu link was not sent."));
    } finally {
      preparing.current = false;
    }
  };

  return (
    <>
      <PartHeading part="family" />
      <div className="br-block" data-testid="beo-record-family-rows">
        <div className="br-rr">
          <span className="br-rl">Menu choices</span>
          <span className="br-val" data-testid="beo-record-family-menu">
            {menuTone ? <Chip tone={menuTone}>{menuChoicesWordsOf(party, reads.now)}</Chip> : menuChoicesWordsOf(party, reads.now)}
          </span>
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
          <span className="br-val" data-testid="beo-record-family-rsvp">
            <Chip tone={rsvpToneOf(rsvp.data)} wrap>{rsvpWordsOf(rsvp.data)}</Chip>
          </span>
        </div>
      </div>
      <p className="br-mu" style={{ margin: "16px 0 0" }} data-testid="beo-record-family-copy-group">{FAMILY_LINK_WORDS.copyGroup}</p>
      <div className="br-actions" style={{ marginTop: 4 }}>
        <button type="button" className="br-tb" onClick={() => void openWhatsapp()} disabled={busy !== null || whatsappOpen} data-testid="beo-record-family-whatsapp">{FAMILY_LINK_WORDS.whatsapp}</button>
        <button type="button" className="br-tb" onClick={() => void link("portal")} disabled={busy !== null} data-testid="beo-record-family-portal">{FAMILY_LINK_WORDS.portal}</button>
        <button type="button" className="br-tb" onClick={() => void link("rsvp")} disabled={busy !== null} data-testid="beo-record-family-rsvp-link">{FAMILY_LINK_WORDS.rsvp}</button>
      </div>
      {canEdit ? (
        <>
          <p className="br-mu" style={{ margin: "16px 0 0" }} data-testid="beo-record-family-send-group">{FAMILY_LINK_WORDS.sendGroup}</p>
          <div className="br-actions" style={{ marginTop: 4 }}>
            <button type="button" className="br-tb" onClick={() => void openMenuLink()} disabled={busy !== null || noChat || sendAsk !== null} data-testid="beo-record-family-menu-link">{FAMILY_LINK_WORDS.menuLink}</button>
          </div>
          {noChat ? <p className="br-said">{NO_CONVERSATION_WORDS}</p> : null}
        </>
      ) : null}
      {refused ? <p role="alert" className="br-refused" data-testid="beo-record-family-refused">{refused}</p> : null}
      <CopyMessageWindow
        open={whatsappOpen}
        language={language}
        onLanguage={setLanguage}
        message={whatsappMessage}
        problem={whatsappProblem}
        copying={copying}
        onCopy={() => void copyWhatsapp()}
        onClose={() => setWhatsappOpen(false)}
      />
      <SendToFamilyWindow
        ask={sendAsk}
        press={press}
        onClose={() => setSendAsk(null)}
        onAnswered={(outcome) => {
          if (outcome.ok) toast("The menu link is in the family's chat.");
          else setRefused(outcome.words);
          menuLinkAnswered(eventId);
        }}
      />
    </>
  );
}
