import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1203 — A NOTICE NEVER STANDS OVER THE CHARGE BUTTON.
 *
 * Reported from the park's till: while adding to an order, the notice at the
 * bottom right covered Charge for many seconds and could not be closed by
 * touch (its cross only appeared on hover). The notice is now drawn at the top
 * of the screen on every size, closes on a tap anywhere on it, always shows
 * its cross, and goes by itself after a few seconds.
 */
const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

describe('the till notice: where it is drawn and how it closes', () => {
  const toast = read('src/components/ui/toast.tsx');
  const toaster = read('src/components/ui/toaster.tsx');
  const viewport = /<ToastPrimitives\.Viewport[\s\S]*?\/>/.exec(toast)?.[0] ?? '';

  it('is drawn at the top on every screen size, never at the bottom', () => {
    expect(viewport).toContain('fixed top-0');
    expect(viewport).not.toContain('bottom-0');
    expect(viewport).not.toContain('top-auto');
    expect(toast).not.toContain('slide-in-from-bottom');
  });

  it('lets presses through the strip that holds it; only the notice itself takes a press', () => {
    expect(viewport).toContain('pointer-events-none');
    expect(toast).toContain('group pointer-events-auto');
  });

  it('always shows its cross: a touch screen has no hover', () => {
    const close = /<ToastPrimitives\.Close[\s\S]*?<\/ToastPrimitives\.Close>/.exec(toast)?.[0] ?? '';
    expect(close).toContain('toast-close');
    expect(close).not.toContain('opacity-0');
    expect(close).not.toContain('group-hover:opacity-100');
  });

  it('closes on a tap anywhere on it and goes by itself after a few seconds', () => {
    expect(toaster).toContain('onClick={() => dismiss(id)}');
    expect(toaster).toContain('<ToastProvider duration={NOTICE_MS}>');
    expect(/const NOTICE_MS = (\d+)/.exec(toaster)?.[1]).toBe('4000');
  });
});
