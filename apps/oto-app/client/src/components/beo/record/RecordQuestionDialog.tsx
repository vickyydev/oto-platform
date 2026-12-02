import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import type { RecordQuestion } from "./RecordContext";

/**
 * SCRUM-1095 (C4): a question the record asks over everything, an open window included ("Save
 * first?" before a print or a link, "Archive this party?", "Reset the family's choices?"), in the
 * leave question's look (LeaveQuestion.tsx): the title, the words, the answers in a row with the
 * main one coral. Esc or a press outside is "no answer" (null).
 */
export function RecordQuestionDialog({ question, onAnswer }: { question: RecordQuestion | null; onAnswer: (id: string | null) => void }) {
  return (
    <AlertDialogPrimitive.Root open={question !== null} onOpenChange={(next) => { if (!next) onAnswer(null); }}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="beo-rec-dialog-scrim" />
        {question ? (
          <AlertDialogPrimitive.Content className="beo-rec br-ask" data-testid="beo-record-question">
            <AlertDialogPrimitive.Title className="br-h2" style={{ flex: "none" }}>{question.title}</AlertDialogPrimitive.Title>
            <AlertDialogPrimitive.Description className="br-body" style={{ margin: "8px 0 0", color: "var(--br-ink-2)" }} data-testid="beo-record-question-words">
              {question.words}
            </AlertDialogPrimitive.Description>
            <div className="br-ask-actions">
              {question.answers.map((a) => (
                <button key={a.id} type="button" className={a.primary ? "br-pb" : "br-qb"} onClick={() => onAnswer(a.id)} data-testid={`beo-record-question-${a.id}`}>
                  {a.label}
                </button>
              ))}
            </div>
          </AlertDialogPrimitive.Content>
        ) : null}
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
