import { useMemo, useState } from 'react';
import { PARTY_MONEY_READ_ONLY, type PartyKitchenChange, type PartyKitchenChoicesAnswer, type PartyKitchenPlan } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/shared/PhoneInput';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { ChildDobPicker } from '@/components/shared/ChildDobPicker';
import { DateField } from '@/components/shared/DateField';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PartyBooking, PartyLineItem, PartyStatus } from '@/types';
import { PARTY_STATUS_LABELS } from '@/lib/party';
import { bahtText } from '@/lib/bahtText';
import { getMenuItems } from '@/mockApi';
import { kitchenChangesOf, kitchenDraftOf, type KitchenDraft } from '@/lib/partyKitchenEdit';
import { Field, Grid2, Section } from './partyEditParts';
import { PartyBarPlanSection, PartyKitchenPlanSection } from './PartyKitchenPlanEditor';
import {
  Sparkles,
  Phone,
  ReceiptText,
  UtensilsCrossed,
  GlassWater,
  Clock,
  Cake,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  X,
  Save,
} from 'lucide-react';

// The patch this form emits — every editable field of a PartyBooking (the POS
// may now edit a party in-place). Protected fields (`id`/`branch`, and the
// POS-owned ledgers) are never part of the patch and stay fixed in `updateParty`.
export type PartyEditPatch = Omit<
  PartyBooking,
  'id' | 'branchId' | 'partyExtraCharges' | 'partyPayments' | 'lastEditedBy' | 'lastEditedById' | 'lastEditedAt'
>;

interface PartyEditFormProps {
  party: PartyBooking;
  /**
   * SCRUM-907 — Save hands over the party's own fields, and the kitchen plan's
   * changes (none when the plan was not read, or nothing in it changed).
   */
  onSave: (patch: PartyEditPatch, kitchenChanges: PartyKitchenChange[]) => void;
  onCancel: () => void;
  /**
   * SCRUM-907 — the kitchen plan the till read from the BEO (SCRUM-906). With
   * it, the kitchen and bar sections are the plan's, written to the BEO on
   * Save; without it (not read), they are the prototype's own, as before.
   */
  kitchenPlan?: Pick<PartyKitchenPlan, 'setMenu' | 'barItems' | 'cake' | 'kitchen'> | null;
  /** A manager or an admin (`pos:party:kitchen_update`) changes the plan; anyone else sees it read-only. */
  mayEditKitchen?: boolean;
  /** The set menu's choice groups, from the OTO App; null while asked or not asked. */
  kitchenChoices?: PartyKitchenChoicesAnswer | null;
  /**
   * SCRUM-1100 (H2, D34 A) — a manager or an admin (`pos:party:deposit_update`)
   * changes the base price, the deposit and its date; anyone else sees the three
   * read-only, and Save never sends them.
   */
  mayEditMoney?: boolean;
  /**
   * SCRUM-1200 (D3.3) — a Custom Party: its kids and adults are its admission lines, so they are
   * shown read-only here and change in Change lines, with the free adults and the total.
   */
  customParty?: boolean;
  /**
   * The package's name as the party's plan names it (the platform's own read); null when the page has
   * no plan. With it the name is shown read-only: the package is chosen at booking, never typed here.
   */
  planPackageName?: string | null;
}

const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).substring(2, 9)}`;

// An editable list of free-text strings (e.g. kids/adults menu items).
function StringListEditor({
  label,
  values,
  onChange,
  placeholder,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="mt-1 space-y-2">
        {values.map((v, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              value={v}
              placeholder={placeholder}
              onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 text-destructive"
              onClick={() => onChange(values.filter((_, j) => j !== i))}
              aria-label={`Remove ${label} item`}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        ))}
        <Button variant="outline" className="gap-1.5 border-dashed h-11 min-h-11 w-full rounded-[10px] text-[13px] font-semibold" onClick={() => onChange([...values, ''])}>
          <Plus className="w-4 h-4" /> Add item
        </Button>
      </div>
    </div>
  );
}

// An editable list of named items with a quantity (kitchen food / bar items).
function QtyItemListEditor({
  label,
  items,
  onChange,
}: {
  label: string;
  items: { id: string; name: string; qty: number }[];
  onChange: (next: { id: string; name: string; qty: number }[]) => void;
}) {
  return (
    <div>
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="mt-1 space-y-2">
        {items.map((it) => (
          <div key={it.id} className="flex items-center gap-2">
            <Input
              value={it.name}
              placeholder="Item name"
              onChange={(e) => onChange(items.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x)))}
            />
            <QuantityStepper
              size="sm"
              value={it.qty}
              min={1}
              onChange={(q) => onChange(items.map((x) => (x.id === it.id ? { ...x, qty: q } : x)))}
              ariaLabel={`${label} quantity`}
            />
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 text-destructive"
              onClick={() => onChange(items.filter((x) => x.id !== it.id))}
              aria-label={`Remove ${label} item`}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          className="gap-1.5 border-dashed h-11 min-h-11 w-full rounded-[10px] text-[13px] font-semibold"
          onClick={() => onChange([...items, { id: newId('it'), name: '', qty: 1 }])}
        >
          <Plus className="w-4 h-4" /> Add item
        </Button>
      </div>
    </div>
  );
}

export function PartyEditForm({
  party,
  onSave,
  onCancel,
  kitchenPlan: planRead = null,
  mayEditKitchen = false,
  kitchenChoices = null,
  mayEditMoney = false,
  customParty = false,
  planPackageName = null,
}: PartyEditFormProps) {
  // SCRUM-907 — the kitchen plan as the form opened on it: its draft, its sections and what Save
  // sends all stand on this one read, so a read of the page landing while the form is open never
  // turns into a change the manager did not make.
  const [kitchenPlan] = useState(() => planRead);
  // A deep-ish working draft. Edits are immutable on nested objects so Cancel
  // (which simply discards this component's state) never leaks into the party.
  const [draft, setDraft] = useState<PartyBooking>(() => ({
    ...party,
    lineItems: party.lineItems.map((li) => ({ ...li })),
    kitchen: {
      ...party.kitchen,
      kidsMenu: [...party.kitchen.kidsMenu],
      adultsMenu: [...party.kitchen.adultsMenu],
      foodItems: party.kitchen.foodItems.map((f) => ({ ...f })),
      cake: { ...party.kitchen.cake },
    },
    bar: party.bar
      ? { ...party.bar, items: party.bar.items ? party.bar.items.map((b) => ({ ...b })) : undefined }
      : undefined,
    timeline: party.timeline.map((t) => ({ ...t })),
  }));

  const set = <K extends keyof PartyBooking>(key: K, value: PartyBooking[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  // SCRUM-907 — the kitchen plan read from the BEO, as the form's own draft; the till's menu for its picker.
  const [kitchenDraft, setKitchenDraft] = useState<KitchenDraft | null>(() => (kitchenPlan ? kitchenDraftOf(kitchenPlan) : null));
  const tillMenu = useMemo(
    () =>
      kitchenPlan && mayEditKitchen
        ? kitchenChoices?.items ?? getMenuItems().flatMap((m) => (m.code ? [{ name: m.name, code: m.code }] : []))
        : [],
    [kitchenPlan, mayEditKitchen, kitchenChoices],
  );

  const setKitchen = (patch: Partial<PartyBooking['kitchen']>) =>
    setDraft((d) => ({ ...d, kitchen: { ...d.kitchen, ...patch } }));

  const setCake = (patch: Partial<PartyBooking['kitchen']['cake']>) =>
    setDraft((d) => ({ ...d, kitchen: { ...d.kitchen, cake: { ...d.kitchen.cake, ...patch } } }));

  const setBar = (patch: Partial<NonNullable<PartyBooking['bar']>>) =>
    setDraft((d) => ({ ...d, bar: { ...(d.bar ?? {}), ...patch } }));

  // --- Bill line items ---
  const setLineItem = (id: string, patch: Partial<PartyLineItem>) =>
    setDraft((d) => ({ ...d, lineItems: d.lineItems.map((li) => (li.id === id ? { ...li, ...patch } : li)) }));
  const addLineItem = () =>
    setDraft((d) => ({ ...d, lineItems: [...d.lineItems, { id: newId('li'), name: '', qty: 1, price: 0 }] }));
  const removeLineItem = (id: string) =>
    setDraft((d) => ({ ...d, lineItems: d.lineItems.filter((li) => li.id !== id) }));

  // --- Timeline (with reorder) ---
  const setTimeline = (next: PartyBooking['timeline']) => set('timeline', next);
  const moveTimeline = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= draft.timeline.length) return;
    const next = [...draft.timeline];
    [next[i], next[j]] = [next[j], next[i]];
    setTimeline(next);
  };

  const kitchenChanges = kitchenPlan && kitchenDraft && mayEditKitchen ? kitchenChangesOf(kitchenPlan, kitchenDraft) : [];
  const additions = kitchenChanges.filter((change): change is Extract<PartyKitchenChange, { op: 'add' }> => change.op === 'add' && change.unitPriceSatang !== 0);
  const confirmAdditions = party.settlement?.state === 'settled' && additions.length > 0;
  const knownSubtotal = additions.reduce((sum, line) => sum + (line.unitPriceSatang ?? 0) * line.qty, 0);
  const hasUnresolved = additions.some((line) => line.unitPriceSatang === undefined);
  const saveLabel = confirmAdditions ? knownSubtotal > 0 ? 'Save and charge new items' : 'Save with unresolved additions' : 'Save changes';
  const handleSave = () => {
    if (confirmAdditions) {
      const lines = additions.map((line) => `${line.name} x ${line.qty}: ${line.unitPriceSatang === undefined ? 'selling price unresolved' : `THB ${bahtText(line.unitPriceSatang * line.qty / 100)}`}`).join('\n');
      if (!window.confirm(`Save these staff-agreed additions on this same party?\n${lines}\nKnown selling-price subtotal: THB ${bahtText(knownSubtotal / 100)} before tax and service. The till will price a linked additional bill; the original receipt stays unchanged.${hasUnresolved ? '\nMissing prices need resolution; they are not free.' : ''}`)) return;
    }
    const {
      id: _id,
      branchId: _branchId,
      partyExtraCharges: _pec,
      partyPayments: _ppy,
      partyDeposits: _pdp,
      lastEditedBy: _leb,
      lastEditedById: _lebi,
      lastEditedAt: _lea,
      ...patch
    } = draft;
    // SCRUM-1200 — on a Custom Party the fields its form does not show (the plan's read can land after
    // Edit opened) stay as the party has them: its lines change in Change lines only.
    const shown: typeof patch = customParty
      ? {
          ...patch,
          packageName: party.packageName,
          basePrice: party.basePrice,
          lineItems: party.lineItems.map((li) => ({ ...li })),
          expectedKids: party.expectedKids,
          expectedAdults: party.expectedAdults,
        }
      : patch;
    // SCRUM-1100 (H2): without the permission the three stay as the party has them.
    onSave(
      mayEditMoney ? shown : { ...shown, basePrice: party.basePrice, deposit: party.deposit, depositDate: party.depositDate },
      kitchenChanges,
    );
  };

  return (
    <div className="h-full flex flex-col min-h-0 gap-2.5">
      {/* Header — SCRUM-1236: the title and its line at the left, Cancel and Save at the right, always in view. */}
      <div className="shrink-0 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex flex-col gap-0.5">
          <h2 className="text-[22px] font-extrabold leading-tight">Edit party</h2>
          <p className="text-muted-foreground text-xs">
            Editing all booking details. Changes save to the party tab and are stamped with you.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" className="gap-1.5 h-11 min-h-11 rounded-[10px] px-3 text-[13px] font-semibold bg-card" onClick={onCancel}>
            <X className="w-5 h-5" />
            Cancel
          </Button>
          <Button className="gap-1.5 h-11 min-h-11 rounded-[10px] px-3 text-[13px] font-semibold" onClick={handleSave}>
            <Save className="w-5 h-5" />
            {saveLabel}
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0 -mx-1 px-1">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pb-2">
          <div className="space-y-2.5">
            {/* Event info — SCRUM-1236: the title across, every other field two to a row. */}
            <Section icon={Sparkles} title="Event info">
              <Field label="Party title">
                <Input value={draft.title} onChange={(e) => set('title', e.target.value)} />
              </Field>
              <Grid2>
                <Field label="Child name">
                  <Input value={draft.childName} onChange={(e) => set('childName', e.target.value)} />
                </Field>
                <Field label="Child age">
                  <ChildDobPicker
                    dateOfBirth={draft.kidDob}
                    age={draft.kidAge ?? null}
                    childName={draft.childName}
                    onChange={({ dateOfBirth, age }) =>
                      setDraft((d) => ({ ...d, kidDob: dateOfBirth, kidAge: age }))
                    }
                  />
                </Field>
              <Field label="Status">
                <Select value={draft.status} onValueChange={(v) => set('status', v as PartyStatus)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PARTY_STATUS_LABELS) as PartyStatus[]).map((s) => (
                      <SelectItem key={s} value={s}>
                        {PARTY_STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Date">
                <DateField value={draft.date} onChange={(next) => set('date', next)} />
              </Field>
                <Field label="Start time">
                  <Input type="time" value={draft.startTime} onChange={(e) => set('startTime', e.target.value)} />
                </Field>
                <Field label="End time">
                  <Input type="time" value={draft.endTime} onChange={(e) => set('endTime', e.target.value)} />
                </Field>
              <Field label="Room / area" wide>
                <Input value={draft.location} onChange={(e) => set('location', e.target.value)} />
              </Field>
                <Field label="Expected kids">
                  <Input
                    type="number"
                    value={draft.expectedKids}
                    readOnly={customParty}
                    disabled={customParty}
                    onChange={(e) => !customParty && set('expectedKids', Number(e.target.value) || 0)}
                  />
                </Field>
                <Field label="Expected adults">
                  <Input
                    type="number"
                    value={draft.expectedAdults}
                    readOnly={customParty}
                    disabled={customParty}
                    onChange={(e) => !customParty && set('expectedAdults', Number(e.target.value) || 0)}
                  />
                </Field>
              {customParty && (
                <p className="col-span-2 text-sm text-muted-foreground" data-testid="party-edit-counts-custom">
                  Change them in Change lines
                </p>
              )}
                <Field label="Party host">
                  <Input value={draft.partyHost ?? ''} onChange={(e) => set('partyHost', e.target.value || undefined)} />
                </Field>
                <Field label="Entertainment host">
                  <Input
                    value={draft.entertainmentHost ?? ''}
                    onChange={(e) => set('entertainmentHost', e.target.value || undefined)}
                  />
                </Field>
              <Field label="Decoration" wide>
                <Input value={draft.decoration ?? ''} onChange={(e) => set('decoration', e.target.value || undefined)} />
              </Field>
              {/* SCRUM-1100 (H3, D36 A): the programme is planned in the BEO, one list. An older
                  Activities text stays readable here and is never typed over from the till. */}
              {party.activities && (
                <Field label="Activities (older box)" wide>
                  <Input value={party.activities} readOnly disabled data-testid="party-edit-activities-older" />
                  <p className="text-xs text-muted-foreground">The programme is planned in the BEO. The party page lists it.</p>
                </Field>
              )}
              </Grid2>
            </Section>

            {/* Parent contact */}
            <Section icon={Phone} title="Parent contact">
              <Grid2>
              <Field label="Parent name">
                <Input value={draft.parentName} onChange={(e) => set('parentName', e.target.value)} />
              </Field>
              <Field label="WhatsApp">
                <PhoneInput
                  value={draft.whatsapp ?? ''}
                  onChange={(v) => set('whatsapp', v || undefined)}
                  label=""
                />
              </Field>
              </Grid2>
              <Field label="POS notes">
                <Textarea
                  value={draft.posNotes ?? ''}
                  onChange={(e) => set('posNotes', e.target.value || undefined)}
                  rows={2}
                />
              </Field>
              <Field label="Staff note (final message)">
                <Textarea
                  value={draft.finalMessage ?? ''}
                  onChange={(e) => set('finalMessage', e.target.value || undefined)}
                  rows={2}
                />
              </Field>
            </Section>
          </div>

          <div className="space-y-2.5">
            {/* Bill — SCRUM-1236: the package, the base price, the deposit and its date, two to a row. */}
            <Section icon={ReceiptText} title="Party bill">
              <Grid2>
                <Field label="Package name">
                  {customParty || planPackageName ? (
                    // SCRUM-1200 — the package chosen at booking, as the plan names it; a Custom Party is its lines.
                    <Input value={customParty ? 'Custom Party' : planPackageName ?? ''} readOnly disabled data-testid="party-edit-package-name" />
                  ) : (
                    <Input
                      value={draft.packageName ?? ''}
                      onChange={(e) => set('packageName', e.target.value || undefined)}
                    />
                  )}
                </Field>
                {/* A Custom Party has no base price: its bill is its lines, changed in Change lines. */}
                {!customParty && (
                  <Field label="Base price (฿)">
                    <Input
                      type="number"
                      value={draft.basePrice}
                      readOnly={!mayEditMoney}
                      disabled={!mayEditMoney}
                      onChange={(e) => mayEditMoney && set('basePrice', Number(e.target.value) || 0)}
                    />
                  </Field>
                )}
                <Field label="Deposit paid (฿)">
                  <Input
                    type="number"
                    value={draft.deposit}
                    readOnly={!mayEditMoney}
                    disabled={!mayEditMoney}
                    onChange={(e) => mayEditMoney && set('deposit', Number(e.target.value) || 0)}
                  />
                </Field>
                <Field label="Deposit date">
                  <DateField
                    value={draft.depositDate ?? ''}
                    readOnly={!mayEditMoney}
                    disabled={!mayEditMoney}
                    clearable
                    onChange={(next) => mayEditMoney && set('depositDate', next || undefined)}
                  />
                </Field>
              </Grid2>
              {!mayEditMoney && <p className="text-sm text-muted-foreground">{PARTY_MONEY_READ_ONLY}</p>}
              {customParty ? (
                <p className="text-sm text-muted-foreground" data-testid="party-edit-bill-custom">
                  This party&apos;s lines and their prices change in Change lines on the party page.
                </p>
              ) : (
              <div>
                <span className="text-sm text-muted-foreground">Add-on line items</span>
                <div className="mt-1 space-y-2">
                  {draft.lineItems.map((li) => (
                    <div key={li.id} className="flex items-center gap-2">
                      <Input
                        className="flex-1"
                        value={li.name}
                        placeholder="Line item"
                        onChange={(e) => setLineItem(li.id, { name: e.target.value })}
                      />
                      <QuantityStepper
                        size="sm"
                        value={li.qty}
                        min={1}
                        onChange={(q) => setLineItem(li.id, { qty: q })}
                        ariaLabel="Line item quantity"
                      />
                      <Input
                        type="number"
                        className="w-24"
                        value={li.price}
                        placeholder="฿"
                        onChange={(e) => setLineItem(li.id, { price: Number(e.target.value) || 0 })}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="shrink-0 text-destructive"
                        onClick={() => removeLineItem(li.id)}
                        aria-label="Remove line item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                  <Button variant="outline" className="gap-1.5 border-dashed h-11 min-h-11 w-full rounded-[10px] text-[13px] font-semibold" onClick={addLineItem}>
                    <Plus className="w-4 h-4" /> Add line item
                  </Button>
                </div>
              </div>
              )}
            </Section>

            {/* Kitchen — SCRUM-907: the BEO's plan when the till read it, else the prototype's own lists. */}
            {kitchenPlan && kitchenDraft ? (
              <PartyKitchenPlanSection
                plan={kitchenPlan}
                draft={kitchenDraft}
                onChange={setKitchenDraft}
                readOnly={!mayEditKitchen}
                choices={kitchenChoices}
                menu={tillMenu}
              />
            ) : (
            <Section icon={UtensilsCrossed} title="Kitchen plan">
              <div className="flex items-center justify-between">
                <span className="text-sm">Kitchen service needed</span>
                <Switch checked={draft.kitchen.needed} onCheckedChange={(v) => setKitchen({ needed: v })} />
              </div>
              {draft.kitchen.needed && (
                <>
                  <Grid2>
                    <Field label="Food service time">
                      <Input
                        type="time"
                        value={draft.kitchen.serviceTime ?? ''}
                        onChange={(e) => setKitchen({ serviceTime: e.target.value || undefined })}
                      />
                    </Field>
                    <div className="flex items-center justify-between self-end pb-2">
                      <span className="text-sm">Set menu</span>
                      <Switch
                        checked={!!draft.kitchen.setMenu}
                        onCheckedChange={(v) => setKitchen({ setMenu: v })}
                      />
                    </div>
                  </Grid2>
                  <StringListEditor
                    label="Kids menu"
                    values={draft.kitchen.kidsMenu}
                    onChange={(next) => setKitchen({ kidsMenu: next })}
                    placeholder="e.g. Mini burgers"
                  />
                  <StringListEditor
                    label="Adults menu"
                    values={draft.kitchen.adultsMenu}
                    onChange={(next) => setKitchen({ adultsMenu: next })}
                    placeholder="e.g. Thai set"
                  />
                  <QtyItemListEditor
                    label="Food items"
                    items={draft.kitchen.foodItems}
                    onChange={(next) => setKitchen({ foodItems: next })}
                  />
                  <div className="rounded-lg bg-primary/10 p-3 space-y-3">
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <Cake className="w-4 h-4 text-primary" /> Cake
                    </div>
                    <Grid2>
                      <Field label="Cake type">
                        <Select
                          value={draft.kitchen.cake.type}
                          onValueChange={(v) => setCake({ type: v as 'none' | 'our' | 'own' })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No cake</SelectItem>
                            <SelectItem value="our">Our cake</SelectItem>
                            <SelectItem value="own">Customer brings own</SelectItem>
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field label="Cake time">
                        <Input
                          type="time"
                          value={draft.kitchen.cake.time ?? ''}
                          onChange={(e) => setCake({ time: e.target.value || undefined })}
                        />
                      </Field>
                    </Grid2>
                    {draft.kitchen.cake.type === 'our' && (
                      <Field label="Cake quantity">
                        <QuantityStepper
                          size="sm"
                          value={draft.kitchen.cake.qty ?? 1}
                          min={1}
                          onChange={(q) => setCake({ qty: q })}
                          ariaLabel="Cake quantity"
                        />
                      </Field>
                    )}
                    <Field label="Cake note">
                      <Input
                        value={draft.kitchen.cake.note ?? ''}
                        onChange={(e) => setCake({ note: e.target.value || undefined })}
                      />
                    </Field>
                  </div>
                </>
              )}
            </Section>
            )}

            {/* Bar */}
            {kitchenPlan && kitchenDraft ? (
              <PartyBarPlanSection
                plan={kitchenPlan}
                draft={kitchenDraft}
                onChange={setKitchenDraft}
                readOnly={!mayEditKitchen}
                choices={kitchenChoices}
                menu={tillMenu}
              />
            ) : (
            <Section icon={GlassWater} title="Bar plan">
              <Field label="Bar service time">
                <Input
                  type="time"
                  value={draft.bar?.serviceTime ?? ''}
                  onChange={(e) => setBar({ serviceTime: e.target.value || undefined })}
                />
              </Field>
              <QtyItemListEditor
                label="Bar items"
                items={draft.bar?.items ?? []}
                onChange={(next) => setBar({ items: next })}
              />
            </Section>
            )}

            {/* Timeline */}
            <Section icon={Clock} title="Run of show">
              <div className="space-y-2">
                {draft.timeline.map((t, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      type="time"
                      className="w-28 shrink-0"
                      value={t.time}
                      onChange={(e) => setTimeline(draft.timeline.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
                    />
                    <Input
                      className="flex-1"
                      value={t.label}
                      placeholder="What happens"
                      onChange={(e) => setTimeline(draft.timeline.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                    />
                    <div className="flex flex-col shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-7"
                        disabled={i === 0}
                        onClick={() => moveTimeline(i, -1)}
                        aria-label="Move earlier"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-7"
                        disabled={i === draft.timeline.length - 1}
                        onClick={() => moveTimeline(i, 1)}
                        aria-label="Move later"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </Button>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-destructive"
                      onClick={() => setTimeline(draft.timeline.filter((_, j) => j !== i))}
                      aria-label="Remove timeline entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  className="gap-1.5 border-dashed h-11 min-h-11 w-full rounded-[10px] text-[13px] font-semibold"
                  onClick={() => setTimeline([...draft.timeline, { time: '', label: '' }])}
                >
                  <Plus className="w-4 h-4" /> Add timeline entry
                </Button>
              </div>
            </Section>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
