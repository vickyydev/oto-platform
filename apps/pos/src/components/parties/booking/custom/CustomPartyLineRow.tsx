import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { CUSTOM_PARTY_CATEGORY_WORDS, type CustomPartyLine } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { satangText } from '@/lib/bahtText';

/**
 * SCRUM-1200 — ONE LINE OF A CUSTOM PARTY, as staff change it: how many, and
 * its price — the price list's, an agreed price typed in baht, or free as
 * agreed (CUSTOM_PARTY_CONTRACT §2.3, §3.4). The admission lines are counted in
 * the Admission category and are never removed here.
 */
export function CustomPartyLineRow({
  line,
  total,
  freeAdults = 0,
  onQuantity,
  onPrice,
  onRemove,
  readOnly = false,
}: {
  line: CustomPartyLine;
  total: number;
  freeAdults?: number;
  onQuantity: (n: number) => void;
  onPrice: (basis: CustomPartyLine['priceBasis'], agreedBaht?: number) => void;
  onRemove: () => void;
  readOnly?: boolean;
}) {
  const [agreedText, setAgreedText] = useState(line.priceBasis === 'agreed' ? String(line.unitSatang / 100) : '');
  useEffect(() => {
    if (line.priceBasis === 'agreed') setAgreedText((t) => (Number(t) * 100 === line.unitSatang ? t : String(line.unitSatang / 100)));
  }, [line.priceBasis, line.unitSatang]);
  const admission = line.category === 'admission';
  const programme = line.category === 'programme';
  const basisButton = (basis: CustomPartyLine['priceBasis'], label: string, disabled = false) => (
    <Button
      type="button"
      size="sm"
      variant={line.priceBasis === basis ? 'default' : 'outline'}
      className="h-8 px-2 text-xs"
      disabled={readOnly || disabled}
      onClick={() => onPrice(basis, basis === 'agreed' ? Number(agreedText) || line.unitSatang / 100 : undefined)}
      data-testid={`custom-line-${basis}`}
    >
      {label}
    </Button>
  );
  return (
    <div className="rounded-xl border p-2.5 space-y-2" data-testid="custom-line">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-sm break-words">{line.name}</div>
          <div className="text-[11px] text-muted-foreground">
            {admission ? (line.audience === 'kids' ? 'Kids' : 'Adults') : CUSTOM_PARTY_CATEGORY_WORDS[line.category]}
            {line.catalogueUnitSatang !== null ? ` · price list ฿${satangText(line.catalogueUnitSatang)}` : ''}
            {line.audience === 'adults' && freeAdults > 0 ? ` · ${Math.min(freeAdults, line.quantity)} free with the kids` : ''}
            {line.priceSetByName && line.priceBasis !== 'catalogue' ? ` · set by ${line.priceSetByName}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="tabular-nums font-bold text-sm" data-testid="custom-line-total">฿{satangText(total)}</span>
          {!admission && !readOnly && (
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
            onChange={(e) => {
              setAgreedText(e.target.value);
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 0) onPrice('agreed', n);
            }}
            data-testid="custom-line-agreed-price"
          />
          <span className="text-[11px] text-muted-foreground">per {line.audience === 'kids' ? 'kid' : line.audience === 'adults' ? 'adult' : 'item'}</span>
        </div>
      )}
    </div>
  );
}
