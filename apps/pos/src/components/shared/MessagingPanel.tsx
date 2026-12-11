import { useEffect, useState } from 'react';
import { inboxApi, type InboxPhoto, type PosInboxContext } from '@/api/inbox';
import { useOperator } from '@/auth/OperatorContext';
import { releaseApi } from '@/api/release';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { fullScreenTill, inboxFailure, openInbox } from '@/lib/openInbox';
import { toast } from '@/hooks/use-toast';

export interface MessagingContext {
  kind: PosInboxContext['kind'];
  branchId: string | null | undefined;
  recordId: string;
  name: string;
}

interface PanelProps {
  context: MessagingContext | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPickupAdded?: () => void;
}

/** Keep the selected family's context local. Only scoped identifiers go to the platform. */
export function MessagingPanel({ context, open, onOpenChange, onPickupAdded }: PanelProps) {
  const { can } = useOperator();
  if (!open || !context) return null;
  const branchId = context.branchId ?? null;
  const mayOpenInbox = can('app:inbox:access', branchId);
  const mayUsePhotos = context.kind === 'dropoff' && can('inbox:conversation:read', branchId) &&
    can('pos:checkin:guardian_manage', branchId);
  if (branchId && (!can(context.kind === 'party' ? 'pos:event:read' : 'pos:checkin:read', branchId) ||
    !can('inbox:conversation:read', branchId) || !can('inbox:conversation:reply', branchId) || (!mayOpenInbox && !mayUsePhotos))) {
    return <Dialog open onOpenChange={onOpenChange}><DialogContent>
      <DialogHeader><DialogTitle>Message parent</DialogTitle>
        <DialogDescription>This account cannot open this conversation at this park. Ask an administrator for access.</DialogDescription>
      </DialogHeader>
    </DialogContent></Dialog>;
  }
  return <Conversation key={context.kind + ':' + context.branchId + ':' + context.recordId}
    mayOpenInbox={mayOpenInbox} mayUsePhotos={mayUsePhotos} context={context} onClose={() => onOpenChange(false)} onPickupAdded={onPickupAdded} />;
}

function Conversation({ context, onClose, onPickupAdded, mayOpenInbox, mayUsePhotos }: {
  mayOpenInbox: boolean; mayUsePhotos: boolean;
  context: MessagingContext; onClose: () => void; onPickupAdded?: () => void;
}) {
  const [id, setId] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [showPhotos, setShowPhotos] = useState(false);
  const [saving, setSaving] = useState(false);
  const { branchId, kind, recordId } = context;
  useEffect(() => {
    if (!branchId) return;
    let current = true;
    void inboxApi.resolve({ branchId, kind, recordId }).then(result => {
      if (current) setId(result);
    }).catch(failure => { if (current) setProblem(inboxFailure(failure)); });
    return () => { current = false; };
  }, [branchId, kind, recordId, attempt]);

  return <Dialog open onOpenChange={value => { if (!value && !saving) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{showPhotos ? 'Add pickup from an Inbox photo' : 'Message parent'}</DialogTitle>
        <DialogDescription>{context.name || (kind === 'party' ? 'Party organizer' : 'Drop-off guardian')}</DialogDescription>
      </DialogHeader>
      {!branchId ? <p role="alert">Select a connected park to open this conversation.</p>
        : !id && !problem ? <p role="status">Finding the conversation…</p> : null}
      {problem && <p role="alert">{problem}</p>}
      {problem && !id && <Button onClick={() => { setProblem(''); setAttempt(n => n + 1); }}>Try again</Button>}
      {id && !showPhotos && <>
        {!mayOpenInbox ? <p>Ask an administrator for Inbox access at this park.</p>
          : fullScreenTill() ? <p>Open the Inbox on a phone, an iPad or a computer to message this parent.</p>
          : <Button onClick={() => { setProblem(''); void openInbox(id, setProblem); }}>Open conversation in Inbox</Button>}
        {mayUsePhotos && <Button variant="outline" onClick={() => { setProblem(''); setShowPhotos(true); }}>
          Add authorized pickup from an Inbox photo
        </Button>}
      </>}
      {id && showPhotos && mayUsePhotos && branchId && <PickupPhotos conversationId={id} context={{ branchId, kind, recordId }}
        saving={saving} setSaving={setSaving} onSaved={() => { onPickupAdded?.(); onClose(); }} />}
    </DialogContent>
  </Dialog>;
}

function PickupPhotos({ conversationId, context, saving, setSaving, onSaved }: {
  conversationId: string; context: PosInboxContext; saving: boolean; setSaving: (busy: boolean) => void; onSaved: () => void;
}) {
  const [page, setPage] = useState<Awaited<ReturnType<typeof inboxApi.photos>> | null>(null);
  const [before, setBefore] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [problem, setProblem] = useState('');
  const [selected, setSelected] = useState<InboxPhoto | null>(null);
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [phone, setPhone] = useState('');
  useEffect(() => {
    let current = true;
    void inboxApi.photos(conversationId, before).then(value => {
      if (current) setPage(value);
    }).catch(failure => { if (current) setProblem(inboxFailure(failure)); });
    return () => { current = false; };
  }, [conversationId, before, attempt]);

  const save = async () => {
    if (!selected || !name.trim() || saving) return;
    setSaving(true);
    setProblem('');
    try {
      const current = await inboxApi.resolve(context);
      if (current !== conversationId) throw new Error('The linked conversation changed. Close this window and open the parent again.');
      const fresh = (await inboxApi.photos(current, before)).photos.find(p => p.id === selected.id);
      if (!fresh) throw new Error('This photo is no longer available in the conversation.');
      const pickup = await releaseApi.promoteFromChat(context.recordId, {
        name: name.trim(), relationship: relationship.trim() || undefined, phone: phone.trim() || undefined, imageUrl: fresh.url,
      });
      toast({ title: 'Pickup added', description: pickup.name + ' has been added to the authorized pickup list.' });
      onSaved();
    } catch (error) {
      setProblem(inboxFailure(error));
    } finally {
      setSaving(false);
    }
  };

  return <>
    {problem && <p role="alert">{problem}</p>}
    {!page && !problem && <p role="status">Loading photos received from this parent…</p>}
    {!page && problem && <Button onClick={() => { setProblem(''); setAttempt(n => n + 1); }}>Retry photos</Button>}
    {page && !selected && <>
      {page.photos.length ? <div className="grid grid-cols-2 gap-3">
        {page.photos.map((photo, index) => <button type="button" key={photo.id} aria-label={'Select received photo ' + (index + 1)}
          className="overflow-hidden rounded-md border" onClick={() => { setSelected(photo); setProblem(''); }}>
          <img className="h-32 w-full object-contain" src={photo.url} alt={'Received photo ' + (index + 1)} referrerPolicy="no-referrer" />
        </button>)}
      </div> : <p>No received pickup photos on this page of the conversation.</p>}
      {page.olderCursor && <Button variant="outline" onClick={() => { setBefore(page.olderCursor!); setPage(null); setProblem(''); }}>
        Look in older messages
      </Button>}
    </>}
    {selected && <form className="space-y-3" onSubmit={e => { e.preventDefault(); void save(); }}>
      <img className="h-32 max-w-full rounded-md object-contain" src={selected.url} alt="Selected pickup photo" referrerPolicy="no-referrer" />
      <p>Confirm this person is authorized to collect the child before saving.</p>
      <Label htmlFor="inbox-pickup-name">Pickup person's name</Label>
      <Input id="inbox-pickup-name" required maxLength={200} value={name} onChange={e => setName(e.target.value)} />
      <Label htmlFor="inbox-pickup-relationship">Relationship (optional)</Label>
      <Input id="inbox-pickup-relationship" value={relationship} onChange={e => setRelationship(e.target.value)} />
      <Label htmlFor="inbox-pickup-phone">Phone (optional)</Label>
      <Input id="inbox-pickup-phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} />
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={saving} onClick={() => setSelected(null)}>Choose another photo</Button>
        <Button type="submit" disabled={saving || !name.trim()}>{saving ? 'Saving…' : 'Save as authorized pickup'}</Button></div>
    </form>}
  </>;
}
