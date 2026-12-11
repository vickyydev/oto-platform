import { useEffect, useMemo, useState } from 'react';
import { MenuItem, ModifierGroup, SelectedModifier } from '@/types';
import { resolveRateToday } from '@/lib/pricingMode';
import { bahtText } from '@/lib/bahtText';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { cn } from '@/lib/utils';
import { isGroupSatisfied, areModifiersValid } from '@/lib/fnb';
import { fnbUnitPrice } from '@/lib/cartWire';
import { getEffectiveModifierGroups } from '@/lib/menu';
import { Check, AlertCircle, StickyNote } from 'lucide-react';

interface ModifierSheetProps {
  open: boolean;
  item: MenuItem | null;
  mode: 'add' | 'edit';
  initialSelections?: SelectedModifier[];
  initialQty?: number;
  initialNote?: string;
  onClose: () => void;
  onSave: (selections: SelectedModifier[], qty: number, note?: string) => void;
}

function groupHint(group: ModifierGroup): string {
  if (group.selectionType === 'single') {
    return group.required ? 'Choose 1' : 'Optional · choose 1';
  }
  const min = group.required ? (group.min ?? 1) : group.min ?? 0;
  const max = group.max;
  if (max != null && min > 0) return `Choose ${min}–${max}`;
  if (max != null) return `Optional · up to ${max}`;
  if (min > 0) return `Choose at least ${min}`;
  return 'Optional · choose any';
}

export function ModifierSheet({
  open,
  item,
  mode,
  initialSelections,
  initialQty = 1,
  initialNote,
  onClose,
  onSave,
}: ModifierSheetProps) {
  // selections keyed by groupId -> chosen option ids
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    const seed: Record<string, string[]> = {};
    for (const sel of initialSelections ?? []) seed[sel.groupId] = [...sel.optionIds];
    setSelections(seed);
    setQty(Math.max(1, initialQty));
    setNote(initialNote ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seeded when the sheet opens for an item: the initial* props are only its starting values, not something to follow while staff choose
  }, [open, item?.id]);

  // Inline groups + groups resolved from the shared library (see lib/menu).
  const effectiveGroups = useMemo(
    () => (item ? getEffectiveModifierGroups(item) : []),
    [item]
  );

  const selectedModifiers: SelectedModifier[] = useMemo(() => {
    return effectiveGroups
      .map((g) => ({ groupId: g.id, optionIds: selections[g.id] ?? [] }))
      .filter((s) => s.optionIds.length > 0);
  }, [effectiveGroups, selections]);

  const unitPrice = item ? fnbUnitPrice(item, selectedModifiers) : 0;
  const canSave = item ? areModifiersValid(item, selectedModifiers) : false;

  if (!item) return null;
  const groups = effectiveGroups;

  const toggleOption = (group: ModifierGroup, optionId: string) => {
    setSelections((prev) => {
      const current = prev[group.id] ?? [];
      const isSelected = current.includes(optionId);

      if (group.selectionType === 'single') {
        // Tapping the selected option clears it only when the group is optional.
        if (isSelected) return { ...prev, [group.id]: group.required ? current : [] };
        return { ...prev, [group.id]: [optionId] };
      }

      // multi
      if (isSelected) {
        return { ...prev, [group.id]: current.filter((id) => id !== optionId) };
      }
      const max = group.max ?? Infinity;
      if (current.length >= max) return prev; // at max, ignore further adds
      return { ...prev, [group.id]: [...current, optionId] };
    });
  };

  const handleSave = () => {
    if (!canSave) return;
    const trimmed = note.trim();
    onSave(selectedModifiers, qty, trimmed.length > 0 ? trimmed : undefined);
  };

  /*
   * SCRUM-1236 — the owner's design of 11 December: a wide sheet (800px on the
   * counter iPad) on the page's tint, the dish's name in a white head, each
   * group's options three to a row as 48px buttons, and the quantity and Add
   * at a white foot. What is chosen, what is required and the price are as
   * before.
   */
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[800px] p-0 gap-0 overflow-hidden rounded-[20px] bg-background">
        <DialogHeader className="px-6 pt-5 pb-3.5 border-b bg-card text-left">
          <DialogTitle className="text-[22px] font-extrabold">{item.name}</DialogTitle>
          <DialogDescription>
            Base ฿{bahtText(resolveRateToday(item.price))} ·{' '}
            {mode === 'edit'
              ? 'Update this item'
              : groups.length > 0
                ? 'Choose options to add'
                : 'Add a note, then add to order'}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[52vh]">
          <div className="px-6 py-4 space-y-5">
            {groups.map((group) => {
              const chosen = selections[group.id] ?? [];
              const satisfied = isGroupSatisfied(group, chosen);
              const showError = group.required && !satisfied;
              return (
                <div key={group.id}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-sm leading-tight">{group.name}</h3>
                      {group.required && (
                        <span className="text-[11px] font-bold uppercase tracking-wide text-primary bg-primary/15 rounded-full px-2 py-0.5">
                          Required
                        </span>
                      )}
                    </div>
                    <span
                      className={cn(
                        'text-xs font-medium',
                        showError ? 'text-amber-500' : 'text-muted-foreground'
                      )}
                    >
                      {groupHint(group)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {group.options.map((opt) => {
                      const selected = chosen.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleOption(group, opt.id)}
                          className={cn(
                            'w-full flex items-center justify-between gap-2 rounded-[12px] border px-3.5 py-1.5 min-h-12 text-left transition-all active:scale-[0.98]',
                            selected
                              ? 'border-primary border-[1.5px] bg-primary/10'
                              : 'bg-card hover:border-primary/50'
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={cn(
                                'flex items-center justify-center shrink-0 border-2 transition-colors',
                                group.selectionType === 'single'
                                  ? 'w-[22px] h-[22px] rounded-full'
                                  : 'w-[22px] h-[22px] rounded-md',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-muted-foreground/40'
                              )}
                            >
                              {selected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                            </span>
                            <span className="text-sm font-semibold leading-tight break-words min-w-0">{opt.name}</span>
                          </div>
                          {resolveRateToday(opt.price) > 0 && (
                            <span className="text-sm font-bold text-primary tabular-nums shrink-0">
                              +฿{bahtText(resolveRateToday(opt.price))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {showError && (
                    <div className="flex items-center gap-1.5 mt-2 text-xs text-amber-500">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Please make a selection to continue.
                    </div>
                  )}
                </div>
              );
            })}

            <div>
              <div className="flex items-center gap-2 mb-2">
                <StickyNote className="w-4 h-4 text-muted-foreground" />
                <h3 className="font-bold text-sm leading-tight">Note</h3>
                <span className="text-xs font-medium text-muted-foreground">
                  Optional · for the kitchen/bar
                </span>
              </div>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. no pickles, extra crispy"
                rows={2}
                className="resize-none text-base bg-card rounded-[12px]"
              />
            </div>
          </div>
        </ScrollArea>

        <div className="border-t bg-card px-6 py-3.5 flex items-center gap-3">
          <QuantityStepper value={qty} onChange={(q) => setQty(Math.max(1, q))} min={1} ariaLabel={item.name} />
          <Button
            size="lg"
            className="flex-1 h-13 rounded-[14px] text-base font-bold"
            disabled={!canSave}
            onClick={handleSave}
          >
            {mode === 'edit' ? 'Save changes' : 'Add to order'} • ฿{bahtText(unitPrice * qty)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
