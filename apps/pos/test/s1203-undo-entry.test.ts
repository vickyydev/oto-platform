import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UNDO_ENTRY_LABEL, UndoEntryPanel, offersUndoEntry } from '@/components/history/UndoEntry';

/**
 * SCRUM-1203 — "UNDO THIS ENTRY" IN HISTORY: offered on a closed sale whose
 * total is ฿0 and nothing refunded, never on a sale with money on it (that is
 * a refund), never twice.
 */

describe('SCRUM-1203 — Undo this entry', () => {
  beforeEach(() => vi.stubGlobal('React', React));

  it('is offered on a closed ฿0 sale only', () => {
    expect(offersUndoEntry({ status: 'finalised', grossSatang: 0, refundedSatang: 0 })).toBe(true);
    // Money on it: that is a refund.
    expect(offersUndoEntry({ status: 'finalised', grossSatang: 10_700, refundedSatang: 0 })).toBe(false);
    // Already undone, voided, or still open.
    expect(offersUndoEntry({ status: 'refunded', grossSatang: 0, refundedSatang: 0 })).toBe(false);
    expect(offersUndoEntry({ status: 'voided', grossSatang: 0, refundedSatang: 0 })).toBe(false);
    expect(offersUndoEntry({ status: 'tendering', grossSatang: 0, refundedSatang: 0 })).toBe(false);
  });

  it('shows the button in the till’s words; without the refund permission, or offline, it waits and says why', () => {
    const allowed = renderToStaticMarkup(
      React.createElement(UndoEntryPanel, { saleId: 'sale-1', mayUndo: true, offline: false, onDone: () => undefined }),
    );
    expect(allowed).toContain(UNDO_ENTRY_LABEL);
    expect(allowed).toContain('there is no money to refund');
    expect(allowed).not.toMatch(/disabled=""[^>]*data-testid="undo-entry"/);
    const refused = renderToStaticMarkup(
      React.createElement(UndoEntryPanel, { saleId: 'sale-1', mayUndo: false, offline: false, onDone: () => undefined }),
    );
    expect(refused).toMatch(/disabled=""[^>]*data-testid="undo-entry"|data-testid="undo-entry"[^>]*disabled=""/);
    expect(refused).toContain('refund permission');
    const offline = renderToStaticMarkup(
      React.createElement(UndoEntryPanel, { saleId: 'sale-1', mayUndo: true, offline: true, onDone: () => undefined }),
    );
    expect(offline).toContain(`${UNDO_ENTRY_LABEL} — online only`);
  });
});
