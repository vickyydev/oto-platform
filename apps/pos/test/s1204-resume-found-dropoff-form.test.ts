import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FoundDropOffForm } from '@/components/till/FoundDropOffForm';

// The dialog renders into a portal, which static markup leaves out: its parts are rendered in place here.
vi.mock('@/components/ui/dialog', async () => {
  const { createElement: h } = await import('react');
  type Part = { children?: React.ReactNode; className?: string; 'data-testid'?: string };
  const inPlace = (tag: string) => ({ children, className, 'data-testid': testId }: Part) =>
    h(tag, { className, 'data-testid': testId }, children);
  return { Dialog: ({ children }: Part) => h('div', null, children), DialogContent: inPlace('div'), DialogHeader: inPlace('div'),
    DialogTitle: inPlace('h2'), DialogDescription: inPlace('p') };
});

/**
 * SCRUM-1204 — RESUMING AN ADD DROP-OFF WHOSE PHOTO DID NOT SAVE. The same
 * form, for the same child and visit, shows what it saved (who collects, the
 * contact number, shown and never ticked for the family) and asks only the
 * photo; the payment is taken only after the photo is saved.
 */
// The window is compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });

const markup = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const props = {
  childName: 'ZZ TEST Child',
  bandShortCode: 'T1-AB12',
  receiptNumber: 'T1-000123',
  form: { missing: ['photo' as const], guardianName: 'ZZ TEST Guardian', guardianPhone: '+66800000101', contactChannel: 'whatsapp' },
  onSave: async () => null,
  onClose: () => undefined,
};

describe('the resumed Drop-Off form', () => {
  it('shows who collects and the number, never a tick, asks the photo, and holds the payment until it is taken', () => {
    const html = markup(createElement(FoundDropOffForm, props));
    expect(html).toContain('data-testid="found-dropoff-form"');
    expect(html).toContain("its form is saved, but ZZ TEST Child's photo is not");
    expect(html).toContain('ZZ TEST Guardian');
    expect(html).toContain('+66800000101 (WhatsApp)');
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("ZZ TEST Child's photo (with parent / guardian in the shot)");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="found-dropoff-form-save"/);
  });
});

describe('the window, from its source', () => {
  it('asks only the photo, shows the saved answers without a tick, and saves before the payment', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const source = readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'components', 'till', 'FoundDropOffForm.tsx'), 'utf8');
    expect(source).toContain('<dt className="text-muted-foreground">Who collects</dt>');
    expect(source).toContain('<dt className="text-muted-foreground">Contact number</dt>');
    expect(source).not.toMatch(/Checkbox|type="checkbox"/);
    expect(source).toContain('<CameraCapture');
    expect(source).toContain("disabled={!photo || saving} onClick={() => void save()} data-testid=\"found-dropoff-form-save\"");
    expect(source).toContain("{saving ? 'Saving the photo…' : 'Save and take the payment'}");
    // It fits the till held sideways: never taller than the screen, scrolled inside.
    expect(source).toContain('className="sm:max-w-lg max-h-[90vh] overflow-y-auto"');
  });
});
