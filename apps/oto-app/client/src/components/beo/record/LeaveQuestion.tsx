import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";

/**
 * SCRUM-1094 (B1; MINIMAL_BRIEF.md 2.7): asked when the record is closed (×, Esc, the browser's
 * Back) while an edit window holds changes not saved. "Stay" keeps everything open; "Close
 * without saving" drops the drafts; "Save and close" saves each open window, then closes.
 */
export function LeaveQuestion({
  open,
  saving,
  onStay,
  onDiscard,
  onSave,
}: {
  open: boolean;
  saving: boolean;
  onStay: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next) onStay(); }}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="beo-rec-dialog-scrim" />
        <AlertDialogPrimitive.Content className="beo-rec br-ask" data-testid="beo-record-leave-question">
          <AlertDialogPrimitive.Title className="br-h2" style={{ flex: "none" }}>Leave with unsaved changes?</AlertDialogPrimitive.Title>
          <AlertDialogPrimitive.Description className="br-body" style={{ margin: "8px 0 0", color: "var(--br-ink-2)" }}>
            Your changes are kept on this device until you save them or close without saving.
          </AlertDialogPrimitive.Description>
          <div className="br-ask-actions">
            <AlertDialogPrimitive.Cancel asChild>
              <button type="button" className="br-qb" data-testid="beo-record-leave-stay">Stay</button>
            </AlertDialogPrimitive.Cancel>
            <button type="button" className="br-qb" onClick={onDiscard} data-testid="beo-record-leave-discard">Close without saving</button>
            <button type="button" className="br-pb" onClick={onSave} disabled={saving} data-testid="beo-record-leave-save">Save and close</button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
