import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { recordFillBaseline, savedReviewFieldsOf } from "@/lib/beo-ai-review";
import { BeoAiReviewDialog, type BeoAiPending } from "../beo-ai-review";
import type { BeoRead } from "./recordModel";

export function RecordAiFill({ eventId, beo, onClose, onApplyingChange }: {
  eventId: string;
  beo: BeoRead & Record<string, unknown>;
  onClose: () => void;
  onApplyingChange: (busy: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState<"paste" | "chat" | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<BeoAiPending | null>(null);
  const saved = savedReviewFieldsOf(beo);
  const baseline = recordFillBaseline(beo);

  async function read(source: "paste" | "chat") {
    if (reading || (source === "paste" ? !text.trim() : !beo.inboxConversationId)) return;
    setReading(source);
    setError("");
    try {
      const response = source === "paste"
        ? await apiRequest("POST", "/api/ai/parse-beo", { eventId, text, existingData: baseline })
        : await apiRequest("POST", `/api/events/${eventId}/beo/ai-fill/inbox`, { existingData: baseline });
      const answer = await response.json();
      if (!answer.review) throw new Error("AI Fill could not read the message.");
      setPending({ review: answer.review, fill: source === "paste" ? { proposals: answer.proposals } : answer.fill, source: answer.source ?? null });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "AI Fill could not reach the server. Try again.");
    } finally {
      setReading(null);
    }
  }

  return (
    <BeoAiReviewDialog
      eventId={eventId} pending={pending} bookedDate={beo.eventDate ?? null}
      bookedCakeMode={typeof baseline.kitchenPlan.cakeMode === "string" ? baseline.kitchenPlan.cakeMode : null}
      held={saved} saved={saved} onClose={onClose} onApproved={onClose} onApplyingChange={onApplyingChange} onBack={() => setPending(null)}
      input={<>
        <Textarea aria-label="Party confirmation" placeholder="Paste the confirmation here" rows={6}
          value={text} onChange={(event) => setText(event.target.value)} disabled={!!reading} data-testid="textarea-ai-fill-beo" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          {beo.inboxConversationId && <Button variant="outline" disabled={!!reading} onClick={() => void read("chat")} data-testid="button-ai-read-chat">
            {reading === "chat" ? "Reading chat…" : "Read linked chat"}
          </Button>}
          <Button disabled={!!reading || !text.trim()} onClick={() => void read("paste")} data-testid="button-ai-parse-beo">
            {reading === "paste" ? "Reading confirmation…" : "Review fill"}
          </Button>
        </DialogFooter>
      </>}
    />
  );
}
