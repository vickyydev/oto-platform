import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { CUSTOM_PARTY_CATEGORY_WORDS, customPartyUnitPriceProblemOf, type CustomPartyLine } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { satangText } from '@/lib/bahtText';
import { CUSTOM_PARTY_ADMISSION_REQUIRED } from './customPartyDraft';

/**
 * SCRUM-1200 — ONE LINE OF A CUSTOM PARTY, as staff change it: how many, and
 * its price — the price list's, an agreed price typed in baht, or free as
 * agreed (CUSTOM_PARTY_CONTRACT §2.3, §3.4). The admission lines are counted in
 * the Admission category and are never removed here while admission is required
 * (`CUSTOM_PARTY_ADMISSION_REQUIRED`). Drawn in the party page's "Change lines"
 * and, opened by a press, in the booking's order review (SCRUM-1218).
 */
export function CustomPartyLineRow({
  line,
  total,
  freeAdults = 0,
  onQuantity,
  onPrice,
  onRemove,
  readOnly = false,
  words = null,
  onCollapse,
}: {
  line: CustomPartyLine;
  total: number;
  freeAdults?: number;
  onQuantity: (n: number) => void;
  onPrice: (basis: CustomPartyLine['priceBasis'], agreedBaht?: number) => void;
  onRemove: () => void;
  readOnly?: boolean;
  /** Plain words under the line (a programme's limit, how its extra children are counted). */
  words?: string | null;
  /** SCRUM-1218 — the line opened in the booking's order review: a press on its name closes it again. */
  onCollapse?: () => void;
}) {
  // A programme's extra children follow the kids and the programme: never counted or removed by hand.
  const extraChild = line.source.kind === 'programme_extra_child';
  const [agreedText, setAgreedText] = useState(line.priceBasis === 'agreed' ? String(line.unitSatang / 100) : '');
  useEffect(() => {
    if (line.priceBasis === 'agreed') setAgreedText((t) => (Number(t) * 100 === line.unitSatang ? t : String(line.unitSatang / 100)));
  }, [line.priceBasis, line.unitSatang]);
  // A price outside its bounds is never taken: the field says why, and the line keeps the price it had.
  const typedProblem = agreedText.trim() === '' ? null : customPartyUnitPriceProblemOf(Math.round(Number(agreedText) * 100));
  const admission = line.category === 'admission';
  const programme = line.category === 'programme';
  const basisButton = (basis: CustomPartyLine['priceBasis'], label: string, disabled = false) => (
    <Button
      type="button"
      size="sm"
      variant={line.priceBasis === basis ? 'default' : 'outline'}
      className="h-8 px-2 text-xs"
      disabled={readOnly || disabled}
      onClick={() => onPrice(basis, basis === 'agreed' ? (!typedProblem && Number(agreedText)) || line.unitSatang / 100 : undefined)}
      data-testid={`custom-line-${basis}`}
    >
      {label}
    </Button>
  );
  const heading = (
    <>
      <div className="font-semibold text-sm break-words">{line.name}</div>
      <div className="text-[11px] text-muted-foreground">
        {admission ? (line.audience === 'kids' ? 'Kids' : 'Adults') : CUSTOM_PARTY_CATEGORY_WORDS[line.category]}
        {line.catalogueUnitSatang !== null ? ` · price list ฿${satangText(line.catalogueUnitSatang)}` : ''}
        {line.audience === 'adults' && freeAdults > 0 ? ` · ${Math.min(freeAdults, line.quantity)} free with the kids` : ''}
        {line.priceSetByName && line.priceBasis !== 'catalogue' && !(line.priceBasis === 'agreed' && line.unitSatang === line.catalogueUnitSatang)
          ? ` · set by ${line.priceSetByName}`
          : ''}
      </div>
    </>
  );
  return (
    <div className="rounded-xl border p-2.5 space-y-2" data-testid="custom-line">
      <div className="flex items-start justify-between gap-2">
        {onCollapse ? (
          <button type="button" className="min-w-0 flex-1 text-left" onClick={onCollapse} aria-expanded="true" data-testid="custom-line-close">
            {heading}
          </button>
        ) : (
          <div className="min-w-0">{heading}</div>
        )}
        <div className="flex items-center gap-1 shrink-0">
          <span className="tabular-nums font-bold text-sm" data-testid="custom-line-total">฿{satangText(total)}</span>
          {(!admission || !CUSTOM_PARTY_ADMISSION_REQUIRED) && !readOnly && !extraChild && (
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={onRemove} aria-label={`Remove ${line.name}`} data-testid="custom-line-remove">
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!programme && !readOnly && (
          <QuantityStepper
            size="sm"
            value={line.quantity}
            min={line.audience === 'kids' || !admission ? 1 : 0}
            max={500}
            onChange={onQuantity}
            ariaLabel={line.name}
          />
        )}
        {(programme || readOnly) && <span className="text-xs text-muted-foreground">× {line.quantity}</span>}
        <span className="text-xs text-muted-foreground tabular-nums">× ฿{satangText(line.unitSatang)}</span>
        <div className="flex flex-wrap items-center gap-1 ml-auto">
          {basisButton('catalogue', 'Price list', line.catalogueUnitSatang === null)}
          {basisButton('agreed', 'Agreed price')}
          {basisButton('free', 'Free as agreed')}
        </div>
      </div>
      {line.priceBasis === 'agreed' && !readOnly && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Agreed price ฿</span>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            value={agreedText}
            placeholder="Type the price"
            className="h-9 w-32 tabular-nums"
            aria-invalid={typedProblem ? true : undefined}
            onChange={(e) => {
              setAgreedText(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value.trim() !== '' && !customPartyUnitPriceProblemOf(Math.round(n * 100))) onPrice('agreed', n);
            }}
            data-testid="custom-line-agreed-price"
          />
          <span className="text-[11px] text-muted-foreground">per {line.audience === 'kids' || extraChild ? 'kid' : line.audience === 'adults' ? 'adult' : 'item'}</span>
        </div>
      )}
      {line.priceBasis === 'agreed' && !readOnly && typedProblem && (
        <p className="text-xs text-destructive" role="alert" data-testid="custom-line-price-problem">
          {typedProblem} The line keeps ฿{satangText(line.unitSatang)}.
        </p>
      )}
      {words && (
        <p className="text-[11px] text-muted-foreground" data-testid="custom-line-words">
          {words}
        </p>
      )}
    </div>
  );
}
