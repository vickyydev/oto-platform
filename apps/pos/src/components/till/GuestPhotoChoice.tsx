import type { ApiBody, ApiResponse } from '@oto/api-types';
import { useEffect, useRef, useState } from 'react';
import { newId } from '@oto/shared';
import { api, idemKey } from '@/api/client';
import { displayRequest } from '@/api/display';
import { useLanguage } from '@/i18n/LanguageContext';
import { Button } from '@/components/ui/button';

type Offer = NonNullable<ApiResponse<'/display/guest-photo', 'get'>['offer']>;
type Choice = NonNullable<Offer['choice']>;

export function SavedPhotoButtons({ url, choice, disabled, onChoose, registerMatch }: {
  registerMatch?: (accept: (() => void) | null) => void;
  url: string; choice: Choice | null; disabled?: boolean; onChoose: (value: Choice) => void;
}) {
  const { t } = useLanguage();
  const [loaded, setLoaded] = useState<string | null>(null);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const register = useRef(registerMatch);
  register.current = registerMatch;
  useEffect(() => {
    register.current?.(loaded === url && !choice && !disabled ? () => choose.current('matches') : null);
    return () => register.current?.(null);
  }, [loaded, url, choice, disabled]);
  return <div className="space-y-3" data-testid="guest-saved-photo">
    <img src={url} onLoad={() => setLoaded(url)} alt={t('guestPhoto.previous')} className="max-h-48 max-w-full rounded-xl object-contain" />
    <div className="flex flex-wrap gap-3">
      {(['matches', 'new'] as const).map(value => <Button key={value} type="button" disabled={disabled}
        aria-pressed={choice === value} variant={choice === value ? 'default' : 'outline'} className="min-h-14 px-5 text-lg"
        onClick={() => onChoose(value)}>{t(value === 'matches' ? 'guestPhoto.same' : 'guestPhoto.new')}</Button>)}
    </div>
  </div>;
}

/** The box continues to carry its existing consent form. The paired screen
 * reads the private preview separately, with its own display credential. */
export function PairedSavedPhoto({ bearer, visitorId, slotId, revision, disabled, onPending, registerMatch }: {
  registerMatch?: (accept: (() => void) | null) => void;
  bearer: string; visitorId: string; slotId: string; revision: string; disabled: boolean; onPending: (pending: boolean) => void;
}) {
  const { t } = useLanguage();
  const query = new URLSearchParams({ visitorId, slotId }).toString();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [preview, setPreview] = useState<{ generation: string; url: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    displayRequest<ApiResponse<'/display/guest-photo', 'get'>>(bearer, 'GET', '/guest-photo?' + query, undefined, abort.signal)
      .then(result => { if (!abort.signal.aborted) setOffer(result.offer); })
      .catch(() => { if (!abort.signal.aborted) setOffer(null); });
    return () => abort.abort();
  }, [bearer, query, revision, retry]);
  const pendingCallback = useRef(onPending);
  pendingCallback.current = onPending;
  const awaitingChoice = !!offer && offer.choice === null;
  useEffect(() => { pendingCallback.current(awaitingChoice); }, [awaitingChoice]);
  const generation = offer?.generation;
  useEffect(() => {
    if (!generation) return;
    const abort = new AbortController();
    displayRequest<ApiResponse<'/display/guest-photo/preview', 'get'>>(bearer, 'GET', '/guest-photo/preview?' + query + '&generation=' + generation, undefined, abort.signal)
      .then(result => { if (!abort.signal.aborted) { setPreview({ generation, url: result.url }); setFailed(false); } })
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [bearer, query, generation, retry]);
  if (!offer) return null;
  const choose = async (choice: Choice) => {
    if (disabled || pending || offer.choice !== null) return;
    setPending(true);
    try {
      await displayRequest(bearer, 'POST', '/guest-photo/choice', { visitorId, slotId, generation, choice });
      setOffer({ ...offer, choice });
      setFailed(false);
    } catch { setFailed(true); }
    finally { setPending(false); }
  };
  return <div>
    {preview && preview.generation === generation && <SavedPhotoButtons url={preview.url} choice={offer.choice} registerMatch={registerMatch}
      disabled={disabled || pending || offer.choice !== null} onChoose={value => { void choose(value); }} />}
    {failed && <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t('guestPhoto.retry')}</Button>}
  </div>;
}

export function PublishSavedPhoto({ stationId, visitorId, slotId, childId, fileId, choice, onChoice, onReady }: {
  stationId: string; visitorId: string; slotId: string; childId: string; fileId: string; choice: Choice | null;
  onChoice: (value: Choice) => void; onReady: () => void;
}) {
  const callbacks = useRef({ onChoice, onReady });
  callbacks.current = { onChoice, onReady };
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let generation = newId();
    const form = { visitorId, slotId };
    const query = new URLSearchParams(form).toString();
    const post = (offer: ApiBody<'/stations/{id}/guest-photo', 'post'>['offer']) =>
      api.post<ApiResponse<'/stations/{id}/guest-photo', 'post'>>(
        `/stations/${encodeURIComponent(stationId)}/guest-photo`, { ...form, offer }, { idempotencyKey: idemKey() },
      );
    const close = (id: string) => post({ close: id }).catch(() => undefined);
    async function sync(publish: boolean) {
      try {
        if (publish) {
          await post({ generation, childId, fileId, choice });
          if (stopped) { await close(generation); return; }
          callbacks.current.onReady();
        }
        if (!choice) {
          const result = await api.get<ApiResponse<'/stations/{id}/guest-photo', 'get'>>(
            `/stations/${encodeURIComponent(stationId)}/guest-photo?${query}`,
          );
          if (stopped) return;
          if (!result.offer) { generation = newId(); timer = setTimeout(() => void sync(true), 1000); return; }
          if (result.offer.generation !== generation) return;
          if (result.offer.choice) { callbacks.current.onChoice(result.offer.choice); return; }
        }
        // Renew an acknowledged offer only while this visitor's form is open.
        if (!stopped) timer = setTimeout(() => {
          if (choice) generation = newId();
          void sync(!!choice);
        }, choice ? 4 * 60_000 : 400);
      } catch { if (!stopped) timer = setTimeout(() => void sync(publish), 2000); }
    }
    void sync(true);
    return () => { stopped = true; clearTimeout(timer); void close(generation); };
  }, [stationId, visitorId, slotId, childId, fileId, choice]);
  return null;
}
