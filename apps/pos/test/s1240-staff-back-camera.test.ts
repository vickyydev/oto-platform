import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraCapture, cameraRequest } from '@/components/shared/CameraCapture';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string) => key }) }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/**
 * SCRUM-1240 — THE DROP-OFF PHOTO ON THE STAFF IPAD OPENS THE BACK CAMERA
 * (owner, 11 Dec). The till's own capture asks for the back camera first and
 * any camera when there is none; the family's screen keeps its front camera.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];

function camera(refuseFirst?: string) {
  const stream = { getTracks: () => [{ stop: vi.fn() }] };
  let calls = 0;
  const getUserMedia = vi.fn((_constraints: MediaStreamConstraints) => {
    calls += 1;
    if (refuseFirst && calls === 1) return Promise.reject(Object.assign(new Error('refused'), { name: refuseFirst }));
    return Promise.resolve(stream);
  });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  return getUserMedia;
}

async function openCamera(preferBackCamera?: boolean) {
  const view = renderHook(() => CameraCapture({ onCapture: () => undefined, ...(preferBackCamera ? { preferBackCamera } : {}) }), {});
  const all = () => elements(view.result.current);
  (all().find((node) => node.type === 'video')!.props.ref as { current: unknown }).current = { srcObject: null, play: async () => undefined };
  (all().find((node) => node.props['data-testid'] === 'camera-start')!.props.onClick as () => void)();
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  return view;
}

describe('SCRUM-1240: which camera opens', () => {
  it('the staff tablet asks for the back camera first; the family screen keeps the front one', () => {
    expect(cameraRequest(true)).toEqual({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    expect(cameraRequest(false)).toEqual({ video: { facingMode: 'user' }, audio: false });
  });

  it('a staff capture opens the back camera, and any camera when there is no back one', async () => {
    const back = camera();
    (await openCamera(true)).unmount();
    expect(back.mock.calls[0]![0]).toEqual(cameraRequest(true));

    const fallback = camera('OverconstrainedError');
    (await openCamera(true)).unmount();
    expect(fallback.mock.calls.map((call) => call[0])).toEqual([cameraRequest(true), { video: true, audio: false }]);
  });

  it('left out, the front camera as before, and a refusal by the person is not asked again', async () => {
    const front = camera();
    (await openCamera()).unmount();
    expect(front.mock.calls.map((call) => call[0])).toEqual([cameraRequest(false)]);

    const refused = camera('NotAllowedError');
    (await openCamera(true)).unmount();
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
