import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The mobile toolbar scrolls horizontally and clips its children. The guest
// breakdown must render outside that toolbar to stay visible when opened.
const dashboard = readFileSync(
  new URL('../../radar/client/src/pages/funtopia-dashboard.tsx', import.meta.url),
  'utf8',
);
const popover = readFileSync(
  new URL('../../radar/client/src/components/ui/popover.tsx', import.meta.url),
  'utf8',
);
const guestPill = dashboard.slice(dashboard.indexOf('function InParkPill('), dashboard.indexOf('const BRANCH_LABELS:'));

describe('SCRUM-1257 guest breakdown on a phone', () => {
  it('uses the portalled panel for the count button in the scrolling toolbar', () => {
    expect(guestPill).toMatch(/<PopoverTrigger asChild>\s*<button\b[^>]*data-testid="btn-in-park"/);
    expect(guestPill).toMatch(/<PopoverContent\b[^>]*data-testid="in-park-panel"/);
    expect(popover).toMatch(/<PopoverPrimitive\.Portal>\s*<PopoverPrimitive\.Content\b/);
  });

  it('labels the panel with the source of its count and includes both age groups', () => {
    expect(guestPill).toContain('isOngoing ? "Currently in Park" : "Total Guests Today"');
    expect(guestPill).toMatch(/<PopoverContent\b[^>]*aria-label=\{panelTitle\}/);
    expect(guestPill).toContain('>Kids</div>');
    expect(guestPill).toContain('>Adults</div>');
  });
});
