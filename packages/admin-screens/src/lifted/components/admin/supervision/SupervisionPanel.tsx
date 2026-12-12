import { useAdminScreenRuntime } from '../../../runtime/AdminScreenRuntime';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, ShieldCheck, AlertTriangle, Baby, Infinity as InfinityIcon, ClipboardCheck, ArrowUp, ArrowDown, Check } from "lucide-react";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { useCatalogStore } from "../../../runtime/AdminScreenRuntime";



import { type SupervisionBand, type SupervisionPolicy, type SupervisionRequirement, type SiblingWaiver, type ConfirmationItem } from "../../../model/types";
import { AdminNoticeBanner } from "../NotSavedNotice";
import { TextInput, SelectInput } from "../discounts/fields";
import { useCareCapabilities, type SupervisionPanelPorts } from '../../../runtime/care';

/** The parts of the policy the platform stores, as one comparable value. */
const policyKey = (p: SupervisionPolicy): string =>
  JSON.stringify({
    bands: [...p.bands].sort((a, b) => a.minAge - b.minAge),
    siblingWaiver: p.siblingWaiver,
    confirmations: [...p.confirmations].sort((a, b) => a.order - b.order),
  });

const REQUIREMENT_OPTIONS: { value: SupervisionRequirement; label: string }[] = [
  { value: 'nanny', label: 'Nanny required' },
  { value: 'drop_off', label: 'Drop-off required' },
  { value: 'none', label: 'No requirement' },
];

const requirementLabel = (r: SupervisionRequirement) =>
  REQUIREMENT_OPTIONS.find((o) => o.value === r)?.label ?? r;

// Validate that the bands cover every age 0–18 with exactly one band: no gaps,
// no overlaps. Returns human-readable problems (empty = valid). Open-ended top
// band (maxAge null) is allowed only as the highest band.
function validateBands(bands: SupervisionBand[]): string[] {
  const problems: string[] = [];
  if (bands.length === 0) {
    return ['Add at least one age band so every child resolves to a rule.'];
  }

  for (const b of bands) {
    if (!Number.isFinite(b.minAge) || b.minAge < 0) {
      problems.push(`“${b.label || 'Unnamed band'}” has an invalid minimum age.`);
    }
    if (b.maxAge !== null && b.maxAge < b.minAge) {
      problems.push(
        `“${b.label || 'Unnamed band'}” has a maximum age below its minimum.`
      );
    }
  }

  const sorted = [...bands].sort((a, b) => a.minAge - b.minAge);

  // Exactly one open-ended (top) band, and it must be the last one.
  const openCount = sorted.filter((b) => b.maxAge === null).length;
  if (openCount > 1) {
    problems.push('Only the highest band may have no upper bound.');
  } else if (openCount === 1 && sorted[sorted.length - 1]!.maxAge !== null) {
    problems.push('The band with no upper bound must be the highest one.');
  }

  // Must start at age 0.
  if (sorted[0]!.minAge !== 0) {
    problems.push(`Bands should start at age 0 (lowest band starts at ${sorted[0]!.minAge}).`);
  }

  // Contiguous, non-overlapping: each band starts exactly where the previous ended +1.
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (prev.maxAge === null) {
      problems.push('A band with no upper bound must be last — ages after it can never resolve.');
      break;
    }
    if (cur.minAge <= prev.maxAge) {
      problems.push(
        `“${prev.label || prev.minAge}” and “${cur.label || cur.minAge}” overlap at age ${cur.minAge}.`
      );
    } else if (cur.minAge > prev.maxAge + 1) {
      problems.push(
        `Gap between ages ${prev.maxAge} and ${cur.minAge} — no band covers ${prev.maxAge + 1}.`
      );
    }
  }

  // Top band should cover the upper end (18) so older kids resolve.
  const top = sorted[sorted.length - 1]!;
  if (top.maxAge !== null && top.maxAge < 18) {
    problems.push(`No band covers ages above ${top.maxAge} — add an open-ended top band or extend it.`);
  }

  return problems;
}

let bandSeq = 0;
const newBandId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `band-${Date.now()}-${bandSeq++}`;

let confirmationSeq = 0;
const newConfirmationId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `confirmation-${Date.now()}-${confirmationSeq++}`;

/**
 * Admin editor for the configurable child-supervision policy: the age → required
 * service bands and the staff sibling-waiver rule. Edits land in the live shared
 * store via useCatalogStore so the till sees them in-session, and "Save changes"
 * writes them to the park's platform config (S2-13 round 2 — audited there);
 * the screen opens on what the platform holds.
 */
export function SupervisionPanel() {
  const runtime = useAdminScreenRuntime();
  const getActiveBranch = runtime.reads.getActiveBranch;
  const apiBranchIdForSlug = runtime.api.catalogBridge.apiBranchIdForSlug;
  const boardApi = runtime.api.checkin.boardApi;
  const checkinApi = runtime.api.checkin.checkinApi;
  const TILL_NOT_LINKED = runtime.api.checkin.TILL_NOT_LINKED;

  const { supervisionPolicy, mutators } = useCatalogStore();
  // --- The platform's copy: loaded on open, saved on demand ---
  const branchSlug = getActiveBranch().id;
  const platformId = apiBranchIdForSlug(branchSlug);
  const owner = runtime.session?.operator;
  const contextKey = `${owner?.id ?? ''}:${platformId ?? ''}`;
  const ownerRef = useRef(contextKey);
  ownerRef.current = contextKey;
  const scope = useCareCapabilities(runtime.transport, owner?.id, Boolean(platformId), owner, platformId ?? undefined);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [loading, setLoading] = useState(Boolean(platformId));
  const [attempt, setAttempt] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(platformId ? null : TILL_NOT_LINKED);

  const adopt = useCallback(
    (policy: SupervisionPolicy) => {
      mutators.updateSupervisionPolicy({
        bands: policy.bands,
        siblingWaiver: policy.siblingWaiver,
        confirmations: policy.confirmations,
      });
    },
    [mutators],
  );

  useEffect(() => {
    if (!platformId) {
      setSaveError(TILL_NOT_LINKED);
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    checkinApi
      .config(platformId)
      .then((c) => {
        if (live && ownerRef.current === contextKey) { adopt(c.policy); setSaveError(null); }
      })
      .catch((err: unknown) => live && setSaveError(err instanceof Error ? err.message : 'Could not load the policy.'))
      .finally(() => { if (live && ownerRef.current === contextKey) setLoading(false); });
    return () => {
      live = false;
    };
  }, [platformId, adopt, TILL_NOT_LINKED, checkinApi, contextKey, attempt]);

  const persistPolicy: SupervisionPanelPorts['savePolicy'] = async (policy, isCurrent = () => true) => {
    const current = () => Boolean(platformId) && mounted.current && ownerRef.current === contextKey && scopeRef.current.canManageCare && isCurrent();
    if (!current() || !platformId) throw new Error('This supervision editor is no longer available.');
    await boardApi.savePolicy(platformId, { bands: policy.bands, siblingWaiver: policy.siblingWaiver });
    if (!current()) throw new Error('This supervision editor is no longer available.');
    const after = await boardApi.saveConfirmations(platformId,
      [...policy.confirmations].sort((a, b) => a.order - b.order).map((c, i) => ({ ...c, order: i })),
    );
    if (!current()) throw new Error('This supervision editor is no longer available.');
    adopt(after.policy);
    return after.policy;
  };
  return <SupervisionPanelWithPorts key={contextKey} ports={{ policy: supervisionPolicy, connected: Boolean(platformId),
    contextKey, canManage: scope.canManageCare, authorityMessage: scope.authorityMessage, loading, error: saveError,
    onRetry: () => { setAttempt(value => value + 1); }, savePolicy: persistPolicy,
    onDraftChange: next => mutators.updateSupervisionPolicy(next),
  }} />;
}

export function SupervisionPanelWithPorts({ ports }: { ports: SupervisionPanelPorts }) {
  const [supervisionPolicy, setPolicy] = useState(ports.policy);
  const policyRef = useRef(supervisionPolicy);
  policyRef.current = supervisionPolicy;
  const { bands, siblingWaiver, confirmations } = supervisionPolicy;
  const [savedKey, setSavedKey] = useState(policyKey(ports.policy));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const canManage = ports.canManage !== false && !ports.loading;
  const manageRef = useRef(canManage);
  manageRef.current = canManage;
  const contextRef = useRef(ports.contextKey);
  contextRef.current = ports.contextKey;
  const mounted = useRef(true);
  const busyRef = useRef(false);
  const preserveDraft = useRef(false);
  const draftEpoch = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (preserveDraft.current || policyKey(ports.policy) === policyKey(policyRef.current)) return;
    setPolicy(ports.policy);
    setSavedKey(policyKey(ports.policy));
    setSaved(false);
  }, [ports.policy]);
  const mutators = {
    updateSupervisionPolicy: (patch: Partial<SupervisionPolicy>) => {
      if (!manageRef.current) return;
      const next = { ...policyRef.current, ...patch };
      draftEpoch.current++;
      if (busyRef.current) preserveDraft.current = true;
      policyRef.current = next;
      setPolicy(next);
      setSaved(false);
      ports.onDraftChange?.(next);
    },
  };
  const dirty = policyKey(supervisionPolicy) !== savedKey;
  const handleSave = async () => {
    if (!ports.connected || !manageRef.current || busyRef.current) return;
    const epoch = draftEpoch.current, owner = ports.contextKey;
    const isCurrent = () => mounted.current && manageRef.current && contextRef.current === owner;
    busyRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const after = await ports.savePolicy(supervisionPolicy, isCurrent);
      if (!isCurrent()) return;
      setSavedKey(policyKey(after));
      if (draftEpoch.current !== epoch) { preserveDraft.current = true; return; }
      preserveDraft.current = false;
      setPolicy(after);
      setSaved(true);
    } catch (err) {
      if (isCurrent()) { setSaveError(err instanceof Error ? err.message : 'Could not save.'); setSaved(false); }
    } finally {
      busyRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  const sortedConfirmations = useMemo(
    () => [...confirmations].sort((a, b) => a.order - b.order),
    [confirmations],
  );

  const problems = useMemo(() => validateBands(bands), [bands]);
  const sorted = useMemo(
    () => [...bands].sort((a, b) => a.minAge - b.minAge),
    [bands]
  );

  const patchBand = (id: string, fields: Partial<SupervisionBand>) => {
    mutators.updateSupervisionPolicy({
      bands: bands.map((b) => (b.id === id ? { ...b, ...fields } : b)),
    });
  };

  const addBand = () => {
    // Start the new band one above the current highest bounded band.
    const maxBounded = bands.reduce(
      (m, b) => (b.maxAge !== null && b.maxAge > m ? b.maxAge : m),
      -1
    );
    const minAge = maxBounded + 1;
    const band: SupervisionBand = {
      id: newBandId(),
      label: `${minAge}+`,
      minAge,
      maxAge: null,
      requirement: 'none',
    };
    mutators.updateSupervisionPolicy({ bands: [...bands, band] });
  };

  const removeBand = (id: string) => {
    mutators.updateSupervisionPolicy({ bands: bands.filter((b) => b.id !== id) });
  };

  const patchWaiver = (fields: Partial<SiblingWaiver>) => {
    mutators.updateSupervisionPolicy({
      siblingWaiver: { ...siblingWaiver, ...fields },
    });
  };

  const patchConfirmation = (id: string, fields: Partial<ConfirmationItem>) => {
    mutators.updateSupervisionPolicy({
      confirmations: confirmations.map((c) => (c.id === id ? { ...c, ...fields } : c)),
    });
  };

  const addConfirmation = () => {
    const maxOrder = confirmations.reduce((m, c) => Math.max(m, c.order), -1);
    const item: ConfirmationItem = {
      id: newConfirmationId(),
      text: '',
      required: true,
      order: maxOrder + 1,
    };
    mutators.updateSupervisionPolicy({ confirmations: [...confirmations, item] });
  };

  const removeConfirmation = (id: string) => {
    mutators.updateSupervisionPolicy({
      confirmations: confirmations.filter((c) => c.id !== id),
    });
  };

  const moveConfirmation = (id: string, direction: -1 | 1) => {
    const idx = sortedConfirmations.findIndex((c) => c.id === id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sortedConfirmations.length) return;
    const a = sortedConfirmations[idx]!;
    const b = sortedConfirmations[swapIdx]!;
    mutators.updateSupervisionPolicy({
      confirmations: confirmations.map((c) => {
        if (c.id === a.id) return { ...c, order: b.order };
        if (c.id === b.id) return { ...c, order: a.order };
        return c;
      }),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {(saveError || ports.error) && <AdminNoticeBanner>{saveError || ports.error}</AdminNoticeBanner>}
      {ports.authorityMessage && <p className="text-sm text-foreground/60">{ports.authorityMessage}</p>}
      {ports.loading && <p className="text-sm text-foreground/60">Loading supervision…</p>}
      {ports.error && ports.onRetry && <Button type="button" variant="outline" onClick={ports.onRetry}>Retry</Button>}
      <fieldset className="contents" disabled={!canManage}>

      {/* Age bands */}
      <section className="rounded-3xl border border-foreground/10 bg-foreground/[0.02] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Baby className="w-4 h-4 text-foreground/50" />
          <h2 className="text-lg font-bold">Age bands</h2>
        </div>
        <p className="mt-1 text-sm text-foreground/50">
          Map a child's age to the supervision the park requires. Bands must be
          contiguous and non-overlapping so every age resolves to exactly one
          rule. Use “No upper bound” for the highest band.
        </p>

        {problems.length > 0 && (
          <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3">
            <div className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-sm font-semibold">
                Fix these so every age resolves cleanly:
              </span>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-xs text-amber-700">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          {/* Header row (desktop) */}
          <div className="hidden gap-2 px-3 text-xs font-semibold uppercase tracking-wider text-foreground/40 sm:grid sm:grid-cols-[1fr_5rem_8rem_1fr_2.5rem]">
            <span>Label</span>
            <span>Min age</span>
            <span>Max age</span>
            <span>Requirement</span>
            <span />
          </div>

          {sorted.map((b) => (
            <div
              key={b.id}
              className="grid grid-cols-1 gap-2 rounded-2xl border border-foreground/10 bg-foreground/[0.02] px-3 py-3 sm:grid-cols-[1fr_5rem_8rem_1fr_2.5rem] sm:items-center sm:py-2"
            >
              <TextInput
                value={b.label}
                placeholder="e.g. 0–4"
                aria-label="Band label"
                onChange={(e) => patchBand(b.id, { label: e.target.value })}
              />
              <TextInput
                type="number"
                inputMode="numeric"
                min={0}
                value={String(b.minAge)}
                aria-label="Minimum age"
                onChange={(e) =>
                  patchBand(b.id, { minAge: Math.max(0, Number(e.target.value) || 0) })
                }
              />
              {b.maxAge === null ? (
                <button
                  type="button"
                  onClick={() => patchBand(b.id, { maxAge: Math.max(b.minAge, 0) })}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-foreground/10 bg-foreground/5 px-3 text-xs text-foreground/50 hover:text-foreground"
                  title="Click to set an upper bound"
                >
                  <InfinityIcon className="w-4 h-4" /> No max
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    min={b.minAge}
                    value={String(b.maxAge)}
                    aria-label="Maximum age"
                    onChange={(e) =>
                      patchBand(b.id, { maxAge: Number(e.target.value) || 0 })
                    }
                  />
                  <button
                    type="button"
                    onClick={() => patchBand(b.id, { maxAge: null })}
                    aria-label="No upper bound"
                    title="No upper bound"
                    className="inline-flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-foreground/10 text-foreground/40 hover:text-foreground"
                  >
                    <InfinityIcon className="w-4 h-4" />
                  </button>
                </div>
              )}
              <SelectInput
                value={b.requirement}
                aria-label="Requirement"
                onChange={(e) =>
                  patchBand(b.id, {
                    requirement: e.target.value as SupervisionRequirement,
                  })
                }
              >
                {REQUIREMENT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </SelectInput>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => removeBand(b.id)}
                aria-label="Remove band"
                className="justify-self-end"
              >
                <Trash2 className="w-4 h-4 text-destructive" />
              </Button>
            </div>
          ))}
        </div>

        <Button onClick={addBand} variant="outline" className="mt-4" disabled={!canManage}>
          <Plus className="w-4 h-4" />
          Add band
        </Button>
      </section>

      {/* Confirmations checklist */}
      <section className="rounded-3xl border border-foreground/10 bg-foreground/[0.02] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-foreground/50" />
          <h2 className="text-lg font-bold">Confirmations</h2>
        </div>
        <p className="mt-1 text-sm text-foreground/50">
          Shown as a checklist on the drop-off/nanny consent screen — at the door
          and on the public booking site — for every unaccompanied child
          registration, whether or not a service fee applies. Required items
          must all be ticked before the parent can continue.
        </p>

        <div className="mt-5 flex flex-col gap-2">
          {sortedConfirmations.length === 0 && (
            <p className="text-sm text-foreground/40">No confirmations configured yet.</p>
          )}
          {sortedConfirmations.map((c, i) => (
            <div
              key={c.id}
              className="grid grid-cols-1 gap-2 rounded-2xl border border-foreground/10 bg-foreground/[0.02] px-3 py-3 sm:grid-cols-[1fr_5rem_5.5rem_2.5rem] sm:items-center sm:py-2"
            >
              <div className="space-y-2"><TextInput
                value={c.text}
                placeholder="e.g. I will remain within 15 minutes of the venue"
                aria-label="Confirmation text"
                onChange={(e) => patchConfirmation(c.id, { text: e.target.value })}
              />
              <details className="text-sm">
                <summary className="cursor-pointer">Optional translations</summary>
                <div className="mt-2 grid gap-2">
                  {([['th', 'Thai'], ['zh', 'Chinese'], ['ru', 'Russian'], ['fr', 'French']] as const).map(([code, language]) => (
                    <label key={code}>{language}
                      <TextInput value={c.translations?.[code] ?? ''} maxLength={300}
                        onChange={event => patchConfirmation(c.id, { translations: { ...c.translations, [code]: event.target.value } })} />
                    </label>
                  ))}
                </div>
              </details></div>
              <label className="flex items-center justify-center gap-2 text-xs text-foreground/60 sm:justify-self-center">
                <Checkbox
                  checked={c.required}
                  onCheckedChange={(v) => patchConfirmation(c.id, { required: v === true })}
                />
                Required
              </label>
              <div className="flex items-center justify-center gap-1 sm:justify-self-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => moveConfirmation(c.id, -1)}
                  disabled={i === 0}
                  aria-label="Move up"
                  className="h-9 w-9 p-0"
                >
                  <ArrowUp className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => moveConfirmation(c.id, 1)}
                  disabled={i === sortedConfirmations.length - 1}
                  aria-label="Move down"
                  className="h-9 w-9 p-0"
                >
                  <ArrowDown className="w-4 h-4" />
                </Button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => removeConfirmation(c.id)}
                aria-label="Remove confirmation"
                className="justify-self-end"
              >
                <Trash2 className="w-4 h-4 text-destructive" />
              </Button>
            </div>
          ))}
        </div>

        <Button onClick={addConfirmation} variant="outline" className="mt-4">
          <Plus className="w-4 h-4" />
          Add confirmation
        </Button>
      </section>

      {/* Sibling waiver */}
      <section className="rounded-3xl border border-foreground/10 bg-foreground/[0.02] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-foreground/50" />
          <h2 className="text-lg font-bold">Sibling waiver</h2>
        </div>
        <p className="mt-1 text-sm text-foreground/50">
          Let an older sibling “cover” a younger one so staff can waive the
          younger child's requirement at the door. The waiver is offered, never
          applied automatically — staff must choose it, and the action is
          audited with the operator.
        </p>

        <div className="mt-5 flex flex-col gap-4">
          <label className="flex items-center justify-between gap-3 rounded-2xl border border-foreground/10 bg-foreground/[0.02] px-4 py-3">
            <div>
              <div className="text-sm font-semibold">Enable sibling waiver</div>
              <div className="text-xs text-foreground/40">
                When off, no requirement can be waived by a sibling.
              </div>
            </div>
            <input
              type="checkbox"
              checked={siblingWaiver.enabled}
              onChange={(e) => patchWaiver({ enabled: e.target.checked })}
              className="h-5 w-5 accent-primary"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-foreground/50">
                Guardian minimum age
              </span>
              <TextInput
                type="number"
                inputMode="numeric"
                min={0}
                disabled={!siblingWaiver.enabled}
                value={String(siblingWaiver.guardianMinAge)}
                onChange={(e) =>
                  patchWaiver({
                    guardianMinAge: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
              <span className="text-xs text-foreground/35">
                A sibling this age or older can cover a younger child.
              </span>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-foreground/50">
                Waivable requirement
              </span>
              <SelectInput
                disabled={!siblingWaiver.enabled}
                value={siblingWaiver.waivableRequirement}
                onChange={(e) =>
                  patchWaiver({
                    waivableRequirement: e.target
                      .value as SupervisionRequirement,
                  })
                }
              >
                {REQUIREMENT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </SelectInput>
              <span className="text-xs text-foreground/35">
                Only {requirementLabel(siblingWaiver.waivableRequirement).toLowerCase()} can be waived this way.
              </span>
            </label>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-2xl border border-foreground/10 bg-foreground/[0.02] px-4 py-3">
            <div>
              <div className="text-sm font-semibold">Staff-only (at the door)</div>
              <div className="text-xs text-foreground/40">
                When on, the waiver is never offered on customer self-booking —
                only staff at the door may authorize it.
              </div>
            </div>
            <input
              type="checkbox"
              checked={siblingWaiver.staffOnly}
              onChange={(e) => patchWaiver({ staffOnly: e.target.checked })}
              disabled={!siblingWaiver.enabled}
              className="h-5 w-5 accent-primary"
            />
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => void handleSave()}
          disabled={!ports.connected || !canManage || !dirty || saving || problems.length > 0}
        >
          <Check className="w-4 h-4" />
          Save changes
        </Button>
        {saved && !dirty && (
          <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
            <Check className="w-4 h-4" />
            Saved — live in the till.
          </span>
        )}
      </div>
      </fieldset>
    </div>
  );
}
