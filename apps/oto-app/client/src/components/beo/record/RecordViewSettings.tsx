import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { pickerBranches } from "@/lib/branch-picker";
import { beoRecordViewKey } from "@/lib/beo-record-view";
import {
  RECORD_VIEW_ADMINS_ONLY,
  RECORD_VIEW_SWITCH_HINT,
  RECORD_VIEW_SWITCH_LABEL,
  recordViewOn,
  type BeoRecordViewAnswer,
} from "@shared/beoRecordView";
import type { Branch } from "@shared/schema";

const ADMIN_ROLES = ["global_admin", "operator_admin", "admin"];

/**
 * SCRUM-1094 (B7): where the `beo_record_view` switch is turned on or off, park by park, on the
 * BEO settings page (Event Settings, "BEO record"). Off by default. Administrators switch it;
 * managers see where it is on.
 */
export function RecordViewSettings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const mayChange = ADMIN_ROLES.includes(user?.role ?? "");
  const { data: branches = [] } = useQuery<Branch[]>({ queryKey: ["/api/branches"] });
  const { data: view, isLoading } = useQuery<BeoRecordViewAnswer>({ queryKey: beoRecordViewKey, staleTime: 0, refetchOnMount: "always", retry: false });

  const change = useMutation({
    mutationFn: async (body: { branchId: string; on: boolean }) => {
      const res = await apiRequest("PUT", "/api/beo/record-view", body);
      return (await res.json()) as BeoRecordViewAnswer;
    },
    onSuccess: (answer, body) => {
      queryClient.setQueryData(beoRecordViewKey, answer);
      const park = branches.find((b) => b.id === body.branchId)?.name ?? "the park";
      toast({ title: body.on ? `${park} opens parties in the new BEO record` : `${park} opens parties in the side panel again` });
    },
    onError: (error: Error) => {
      toast({ title: "The switch was not changed", description: error.message, variant: "destructive" });
      void queryClient.invalidateQueries({ queryKey: beoRecordViewKey });
    },
  });

  const parks = pickerBranches(branches, view?.parks ?? []);
  return (
    <Card>
      <CardHeader>
        <CardTitle>BEO record</CardTitle>
        <CardDescription>{RECORD_VIEW_SWITCH_HINT}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!mayChange ? <p className="text-sm text-muted-foreground" data-testid="text-record-view-admins-only">{RECORD_VIEW_ADMINS_ONLY}</p> : null}
        {isLoading ? <p className="text-sm text-muted-foreground">Reading the switch…</p> : null}
        {parks.map((park) => {
          const on = recordViewOn(view?.parks, park.id);
          return (
            <div key={park.id} className="flex items-center justify-between gap-4 rounded-md border p-3" data-testid={`row-record-view-${park.id}`}>
              <div className="min-w-0">
                <p className="font-medium truncate">{park.name}</p>
                <p className="text-xs text-muted-foreground">{RECORD_VIEW_SWITCH_LABEL}</p>
              </div>
              <Switch
                checked={on}
                disabled={!mayChange || change.isPending || isLoading}
                onCheckedChange={(next) => change.mutate({ branchId: park.id, on: next })}
                aria-label={`${RECORD_VIEW_SWITCH_LABEL}: ${park.name}`}
                data-testid={`switch-record-view-${park.id}`}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
