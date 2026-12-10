import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISPLAY_PHOTO_COUNTDOWN_S } from '@oto/shared';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { DisplayChildPhoto } from '@/components/till/DisplayChildPhoto';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string, vars?: Record<string, string | number>) =>
    vars ? `${key}:${Object.values(vars).join(',')}` : key }) }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/**
 * SCRUM-1220 — THE DROP-OFF FORM, THE FAMILY'S SIDE (the owner at the park,
 * 10 December, after a drop-off on the counter's till and its customer
 * screen).
 *
 * 1. The family's own trigger for the child's photo on the customer screen:
 *    one press of "Take photo" opens the camera, counts down as the photo
 *    staff ask for does, and takes it; a refused camera leaves a plain line
 *    that the team takes the photo at the counter, never a dead button.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join(' ') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const FILE_ID = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e6f';

describe('1. the family takes the child’s photo themselves on the customer screen', () => {
  const block = (props: Partial<Parameters<typeof DisplayChildPhoto>[0]> = {}) => {
    const stored: string[] = [];
    const view = renderHook((extra: Partial<Parameters<typeof DisplayChildPhoto>[0]>) => DisplayChildPhoto({ mark: 'needed',
      presence: 'available', upload: async () => FILE_ID, onStored: (fileId) => { stored.push(fileId); }, ...props, ...extra }), {});
    const all = () => elements(view.result.current);
    return { view, stored, camera: () => all().find((node) => node.type === CameraCapture),
      fallback: () => all().find((node) => node.props['data-testid'] === 'consent-photo-fallback') };
  };

  it('one press of "Take photo" opens the camera and the countdown takes it; Retake stays theirs', () => {
    const photo = block();
    expect(photo.camera()!.props).toMatchObject({ startLabel: 'camera.take', countdownSeconds: DISPLAY_PHOTO_COUNTDOWN_S });
    // Not the staff's request screen: the family starts it, and may take it again.
    expect(photo.camera()!.props.autoStart).toBeUndefined();
    expect(photo.camera()!.props.retakeAllowed).toBeUndefined();
    // Stored and named to the till as before.
    (photo.camera()!.props.onUploaded as (id: string | null) => void)(FILE_ID);
    expect(photo.stored).toEqual([FILE_ID]);
    expect(photo.fallback()).toBeUndefined();
    photo.view.unmount();
  });

  it('a refused camera leaves a plain line that the team takes the photo at the counter, with no button', () => {
    const photo = block({ trouble: 'refused' });
    expect(photo.camera()).toBeUndefined();
    expect(words(photo.fallback())).toContain('camera.blocked');
    expect(words(photo.fallback())).toContain('superviseConsent.photoByReception');
    photo.view.unmount();
  });

  it('no camera at all says so the same way, and a photo the team holds needs no line', () => {
    expect(words(block({ presence: 'none' }).fallback())).toContain('camera.none');
    expect(block({ presence: 'none', mark: 'taken' }).fallback()).toBeUndefined();
    expect(block({ trouble: 'refused', mark: 'taken' }).fallback()).toBeUndefined();
  });

  it('the camera’s own button reads as the screen asks, and "Start camera" elsewhere', async () => {
    const { renderToStaticMarkup } = await vi.importActual<typeof import('react-dom/server')>('react-dom/server');
    const actualReact = await vi.importActual<typeof import('react')>('react');
    vi.doUnmock('react');
    vi.resetModules();
    const { CameraCapture: Fresh } = await import('@/components/shared/CameraCapture');
    const family = renderToStaticMarkup(actualReact.createElement(Fresh, { onCapture: () => undefined, startLabel: 'ZZ Take photo' }));
    expect(family).toContain('ZZ Take photo');
    expect(family).not.toContain('camera.start');
    const staff = renderToStaticMarkup(actualReact.createElement(Fresh, { onCapture: () => undefined }));
    expect(staff).toContain('camera.start');
  });
});
