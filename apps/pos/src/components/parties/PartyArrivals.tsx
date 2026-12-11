import { useCallback, useEffect, useRef, useState } from 'react';
import { Baby, Loader2, RotateCcw, User, Users } from 'lucide-react';
import {
  newId,
  partyArrivalsDisplay,
  partySettlementLive,
  type PartyArrivalBand,
  type PartyArrivalKind,
  type PartyArrivalsView,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ApiError } from '@/api/client';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { partyWriteBlocker } from '@/api/parties';
import { partyArrivalsApi } from '@/api/partyArrivals';
import { printApi } from '@/api/platform';
import { toast } from '@/hooks/use-toast';
import { useStation } from '@/station/StationContext';
import { PartyArrivalBands } from './PartyArrivalBands';
import { PARTY_CARD } from './partyLayout';
import { useReprintGuard } from '@/components/printing/ReprintGuard';
import { useOperator } from '@/auth/OperatorContext';
import { printAgainRefusal } from '@/lib/printAgainRefusal';
import { jobStateOf, type JobStateView } from '@/lib/printingState';
import type { PartyBooking } from '@/types';

/**
 * SCRUM-1200 (wave 2, arrivals) — PARTY DAY: ONE WRISTBAND PER ARRIVING GUEST.
 *
 * "Kids 7 / 10" and "Adults 3 / 4" (arrived against booked), and two buttons:
 * one press issues ONE band for ONE guest, with no name asked, prints it on
 * this till's band printer and raises the count. Guests beyond the package
 * are shown ("+2 extra kids") and charged when the party is settled.
 *
 * Each press keeps its ids until it has a definite answer, so a press whose
 * answer was lost is sent again as the same band, never a second one.
 */

const KIND_WORDS: Record<PartyArrivalKind, string> = { kid: 'Kids band', adult: 'Adult band' };

/** The station role a party band prints on when its job does not name one. */
const BAND_ROLE: Record<PartyArrivalKind, string> = { kid: 'kids_band', adult: 'adult_band' };
/** SCRUM-1200 — how long the Arrivals block waits before reading the counts again after nothing answered. */
const ARRIVALS_RETRY_MS = 5_000;

/**
 * SCRUM-1208 — the band the last press issued and the job that printed it, so
 * "Band did not come out? Print again" can send that job again.
 * SCRUM-1231 — the line follows that job: "sent to the printer" while it
 * waits, "Printed" once the box reports it printed (read again every few
 * seconds until then), and after Print again it follows the copy.
 */
interface IssuedBand {
  kind: PartyArrivalKind;
  guestName: string;
  shortCode: string | null;
  jobId: string;
  role: string;
  /** SCRUM-1231 — the job is a copy from "Print again": the words say "again". */
  again?: boolean;
}

/** SCRUM-1231 — how often the last band's line reads the station's printing while its job waits. */
export const PARTY_BAND_POLL_MS = 4_000;

/** SCRUM-1231 — the last band's line: its words and tone, from its job's state (null: not read yet). */
export function lastBandWords(view: JobStateView | null, again: boolean): { text: string; tone: string } {
  if (!view || view.state === 'waiting') {
    return { text: again ? 'sent to the printer again' : 'sent to the printer', tone: 'text-muted-foreground' };
  }
  if (view.state === 'printed') {
    return { text: again ? 'Printed again' : 'Printed', tone: 'text-emerald-700 dark:text-emerald-300 font-semibold' };
  }
  return {
    text: view.text,
    tone: view.state === 'sent_unconfirmed' ? 'text-sky-700 dark:text-sky-300' : 'text-rose-700 dark:text-rose-300',
  };
}

/** Whether a failed press is settled (a refusal in words) or may have reached the platform. */
const settled = (err: unknown) => err instanceof ApiError && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT';

/** Reception's block: the F&B surface of the party page does not issue bands. */
export function PartyArrivals({
  party,
  surface,
  paidLateGuests = 0,
  mayDiscardBands = false,
  mayReprint = false,
  onBillMoved,
}: {
  party: PartyBooking;
  surface: 'till' | 'fnb';
  paidLateGuests?: number;
  /** SCRUM-1200 — whether this account may discard a band (`pos:band:discard`). */
  mayDiscardBands?: boolean;
  /** SCRUM-1208 — whether this account may print a band again (`pos:print:reprint`). */
  mayReprint?: boolean;
  /** SCRUM-1200 — a band discarded may take its charge off the party's tab: the page reads its bill again. */
  onBillMoved?: () => void;
}) {
  const { station } = useStation();
  const branchId = apiBranchIdForSlug(party.branchId);
  const [arrivals, setArrivals] = useState<PartyArrivalsView | null>(null);
  const [bands, setBands] = useState<PartyArrivalBand[]>([]);
  const [busy, setBusy] = useState<PartyArrivalKind | null>(null);
  /** SCRUM-1200 — why the last press issued no band, in words that stay under the buttons until the next press. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const pending = useRef<Partial<Record<PartyArrivalKind, { arrivalId: string; actionId: string }>>>({});
  const [lastBand, setLastBand] = useState<IssuedBand | null>(null);
  /** SCRUM-1231 — the last band's job as the station's printing read says it; null until read. */
  const [lastBandView, setLastBandView] = useState<JobStateView | null>(null);
  const [reprinting, setReprinting] = useState(false);
  const { guard, dialog } = useReprintGuard(station?.stationId ?? null);
  const { locked } = useOperator();
  const stationId = station?.stationId ?? null;
  const watchedJobId = lastBand?.jobId ?? null;
  const lastBandWaiting = lastBandView === null || lastBandView.state === 'waiting';

  /**
   * SCRUM-1231 — while the last band's job waits, the station's printing is
   * read every few seconds, so its line turns to Printed by itself. It stops
   * when the job has an answer, when the read does not list it, when the till
   * locks, and when the block closes.
   */
  useEffect(() => {
    if (!watchedJobId || !stationId || locked || !lastBandWaiting) return;
    let live = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      live = false;
      if (timer) clearInterval(timer);
    };
    const read = async () => {
      try {
        const answer = await printApi.stationPrinting(stationId);
        if (!live) return;
        const job = answer.jobs.find((j) => j.id === watchedJobId);
        // Not on this station's read: nothing more to follow; the line keeps "sent to the printer".
        if (!job) return stop();
        const printer = answer.printers.find((p) => p.deviceId === job.deviceId);
        setLastBandView(jobStateOf(job, printer));
      } catch {
        // The line keeps what it showed; the link banner reports the platform.
      }
    };
    void read();
    timer = setInterval(() => void read(), PARTY_BAND_POLL_MS);
    return stop;
  }, [watchedJobId, stationId, locked, lastBandWaiting]);

  const load = useCallback(async () => {
    if (!branchId || surface === 'fnb') return true;
    try {
      const answer = await partyArrivalsApi.get(branchId, party.id);
      setArrivals(answer.arrivals);
      setBands(answer.bands ?? []);
      return true;
    } catch (err) {
      // The counts are shown when the platform answers; the buttons still work. A refusal
      // (a 4xx) is an answer: only a read nothing answered, or a 5xx, is asked again.
      return settled(err);
    }
  }, [branchId, party.id, surface]);

  /** SCRUM-1200 — the party's bands alone, after a press: the counts stay the press's answer. */
  const loadBands = useCallback(async () => {
    if (!branchId || surface === 'fnb') return;
    try {
      setBands((await partyArrivalsApi.get(branchId, party.id)).bands ?? []);
    } catch {
      // The list is shown when the platform answers.
    }
  }, [branchId, party.id, surface]);

  useEffect(() => {
    setArrivals(null);
    setBands([]);
    setLastBand(null);
    setLastBandView(null);
    // SCRUM-1200 — a first read nothing answered is asked again until it answers, never left at "Kids —".
    let live = true;
    let again: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      if (!(await load()) && live) again = setTimeout(() => void read(), ARRIVALS_RETRY_MS);
    };
    void read();
    return () => {
      live = false;
      if (again) clearTimeout(again);
    };
  }, [load]);

  if (!branchId || surface === 'fnb') return null;

  const closed = party.status === 'cancelled' || party.status === 'completed';
  const shown = arrivals ? partyArrivalsDisplay(arrivals) : null;

  const issue = async (kind: PartyArrivalKind) => {
    const blocked = partyWriteBlocker({ branchSlug: party.branchId, stationId: station?.stationId, needsStation: true });
    if (blocked) {
      toast(
        blocked.title === 'Not a till'
          ? { title: blocked.title, description: 'This device is not set up as a till with a band printer, so it cannot print a band.' }
          : blocked,
      );
      return;
    }
    const ids = pending.current[kind] ?? { arrivalId: newId(), actionId: newId() };
    pending.current[kind] = ids;
    setRefusal(null);
    setBusy(kind);
    try {
      const answer = await partyArrivalsApi.issue(party.id, {
        branchId,
        stationId: station!.stationId,
        kind,
        arrivalId: ids.arrivalId,
        actionId: ids.actionId,
      });
      delete pending.current[kind];
      setArrivals(answer.arrivals);
      const bandJob = answer.printJobs.find((j) => j.kind === 'kids_wristband' || j.kind === 'adult_wristband');
      setLastBandView(null);
      setLastBand(
        bandJob && (bandJob.status === 'queued' || bandJob.status === 'printed')
          ? {
              kind,
              guestName: answer.arrival.guestName,
              shortCode: answer.arrival.bandShortCode ?? null,
              jobId: bandJob.id,
              role: bandJob.role ?? BAND_ROLE[kind],
            }
          : null,
      );
      // The new band joins the list, newest first; the counts are the answer's.
      void loadBands();
      toast(
        answer.notes.length > 0
          ? { title: `${KIND_WORDS[kind]} issued — ${answer.arrival.guestName}`, description: answer.notes.join(' ') }
          : {
              title: `${KIND_WORDS[kind]} sent to the printer — ${answer.arrival.guestName}`,
              ...(answer.arrival.bandShortCode ? { description: `Band ${answer.arrival.bandShortCode}` } : {}),
            },
      );
    } catch (err) {
      if (settled(err)) delete pending.current[kind];
      const words = err instanceof Error ? err.message : 'The platform did not answer. Press again to try the same band.';
      setRefusal(`${KIND_WORDS[kind]} not issued: ${words}`);
      toast({ title: 'Band not issued', description: words, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  /** A band discarded since its press is not printed again: a copy would open nothing at the gate. */
  const lastBandGone =
    lastBand?.shortCode != null && bands.some((b) => b.shortCode === lastBand.shortCode && b.status !== 'active');
  const shownBand = lastBand ? lastBandWords(lastBandView, lastBand.again === true) : null;

  const printAgain = (band: IssuedBand) =>
    guard([band.role], () => {
      setReprinting(true);
      void printApi
        .reprintJob(band.jobId, 'Band did not come out — printed again from the party page')
        .then((answer) => {
          toast({
            title: `${KIND_WORDS[band.kind]} sent to the printer again — ${band.guestName}`,
            description: 'The line under Arrivals turns to Printed again when the printer has printed it.',
          });
          // SCRUM-1231 — the line follows the copy until the box reports it.
          setLastBandView(null);
          setLastBand((current) =>
            current && current.jobId === band.jobId ? { ...current, jobId: answer.printJob.id, again: true } : current,
          );
        })
        .catch((err: unknown) =>
          toast({
            title: 'Band not sent again',
            description: printAgainRefusal(err, 'It could not be sent again.'),
            variant: 'destructive',
          }),
        )
        .finally(() => setReprinting(false));
    });

  return (
    <Card className={PARTY_CARD} data-testid="party-arrivals">
      <div className="flex items-center gap-2 mb-2.5 text-sm font-bold">
        <Users className="w-4 h-4 text-primary" />
        Arrivals
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {(['kid', 'adult'] as const).map((kind) => (
          <div key={kind} className={`rounded-[12px] p-3 flex flex-col gap-2 ${kind === 'kid' ? 'bg-sky-500/10' : 'bg-emerald-500/10'}`}>
            <div className="text-lg font-extrabold tabular-nums" data-testid={`party-arrivals-${kind}`}>
              {shown ? (kind === 'kid' ? shown.kids : shown.adults) : kind === 'kid' ? 'Kids —' : 'Adults —'}
            </div>
            <Button
              className="w-full gap-2 h-11 min-h-11 rounded-[12px] text-[13px] font-bold"
              disabled={closed || busy !== null}
              onClick={() => void issue(kind)}
              data-testid={`party-arrivals-issue-${kind}`}
            >
              {busy === kind ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : kind === 'kid' ? (
                <Baby className="w-5 h-5" />
              ) : (
                <User className="w-5 h-5" />
              )}
              {kind === 'kid' ? 'Issue Kids Band' : 'Issue Adult Band'}
            </Button>
          </div>
        ))}
      </div>
      {refusal && (
        <p className="mt-3 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-destructive" role="alert" data-testid="party-arrivals-refusal">
          {refusal}
        </p>
      )}
      {shown?.extra && (
        <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm" data-testid="party-arrivals-extra">
          <span className="font-semibold">{shown.extra}</span>
          <span className="text-muted-foreground">
            {/* SCRUM-1200 — once settled, a band issued for a guest beyond the settled counts is on the tab. */}
            {paidLateGuests > 0
              ? ` · ${paidLateGuests} late guest${paidLateGuests === 1 ? ' has' : 's have'} already paid on the tab`
              : partySettlementLive(party.settlement)
              ? " · a guest banded after the party was settled goes on the party's tab at the package's extra price"
              : " · charged at the package's extra price when the party is settled"}
          </span>
        </p>
      )}
      {lastBand && shownBand && !lastBandGone && (
        <div className="mt-3 rounded-lg border px-3 py-2 space-y-2" data-testid="party-arrivals-last-band">
          <div className="text-sm">
            <span className="font-semibold">{KIND_WORDS[lastBand.kind]}</span>
            {lastBand.shortCode ? <span className="font-mono"> {lastBand.shortCode}</span> : null}
            <span className="text-muted-foreground"> · {lastBand.guestName} · </span>
            <span className={shownBand.tone} data-testid="party-arrivals-last-band-state">
              {shownBand.text}
            </span>
          </div>
          {mayReprint && (
            <Button
              size="sm"
              variant="outline"
              className="w-full gap-2"
              disabled={reprinting || busy !== null}
              onClick={() => void printAgain(lastBand)}
              data-testid="party-arrivals-print-again"
            >
              <RotateCcw className="w-4 h-4" />
              Band did not come out? Print again
            </Button>
          )}
        </div>
      )}
      <PartyArrivalBands bands={bands} mayDiscard={mayDiscardBands} onChange={() => { void load(); onBillMoved?.(); }} />
      <p className="mt-2 text-[11px] text-muted-foreground">
        {closed
          ? 'This party is closed, so no band can be issued.'
          : 'One press prints one band for one guest. The band works at the gate for the whole party day.'}
      </p>
      {dialog}
    </Card>
  );
}
