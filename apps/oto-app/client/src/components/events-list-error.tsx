import { Button } from "@/components/ui/button";

export function EventsListError({ retry, loading }: { retry: () => void; loading: boolean }) {
  return (
    <div role="alert" className="space-y-3 rounded-md border p-4" data-testid="events-list-error">
      <p>The events list could not be read.</p>
      <Button variant="outline" onClick={retry} disabled={loading}>{loading ? "Loading events…" : "Retry events"}</Button>
    </div>
  );
}
