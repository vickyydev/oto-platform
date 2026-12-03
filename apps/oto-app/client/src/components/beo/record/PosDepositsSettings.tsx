import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { pickerBranches } from "@/lib/branch-picker";
import { beoPosDepositsKey } from "@/lib/beo-pos-deposits";
import {
  POS_DEPOSITS_ADMINS_ONLY,
  POS_DEPOSITS_SWITCH_HINT,
  POS_DEPOSITS_SWITCH_LABEL,
  posTakesDepositsIn,
  type BeoPosDepositsAnswer,
} from "@shared/beoPosDeposits";
import type { Branch } from "@shared/schema";

const ADMIN_ROLES = ["global_admin", "operator_admin", "admin"];

/**
 * SCRUM-1137: where "The POS takes deposits here" is turned on or off, park by park, beside the
 * BEO record switch (Event Settings, "BEO record"), by the same people (administrators); managers
 * see where it is on. Off by default: a manager types a party's deposit as before SCRUM-1100 part 2.
 * Each change is recorded in the Activity Logbook (server/beo-pos-deposits-routes.ts).
 */
export function PosDepositsSettings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const mayChange = ADMIN_ROLES.includes(user?.role ?? "");
  const { data: branches = [] } = useQuery<Branch[]>({ queryKey: ["/api/branches"] });
  const { data: view, isLoading } = useQuery<BeoPosDepositsAnswer>({ queryKey: beoPosDepositsKey, staleTime: 0, refetchOnMount: "always", retry: false });

  const change = useMutation({
    mutationFn: async (body: { branchId: string; on: boolean }) => {
      const res = await apiRequest("PUT", "/api/beo/pos-deposits", body);
      return (await res.json()) as BeoPosDepositsAnswer;
    },
    onSuccess: (answer, body) => {
      queryClient.setQueryData(beoPosDepositsKey, answer);
      const park = branches.find((b) => b.id === body.branchId)?.name ?? "the park";
      toast({ title: body.on ? `The POS takes deposits at ${park}` : `Managers type deposits at ${park} again` });
    },
    onError: (error: Error) => {
      toast({ title: "The setting was not changed", description: error.message, variant: "destructive" });
      void queryClient.invalidateQueries({ queryKey: beoPosDepositsKey });
    },
  });

  const parks = pickerBranches(branches, view?.parks ?? []);
  return (
    <Card data-testid="card-pos-deposits">
      <CardHeader>
        <CardTitle>Deposits at the POS</CardTitle>
        <CardDescription data-testid="text-pos-deposits-hint">{POS_DEPOSITS_SWITCH_HINT}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!mayChange ? <p className="text-sm text-muted-foreground" data-testid="text-pos-deposits-admins-only">{POS_DEPOSITS_ADMINS_ONLY}</p> : null}
        {isLoading ? <p className="text-sm text-muted-foreground">Reading the setting…</p> : null}
        {parks.map((park) => {
          const on = posTakesDepositsIn(view?.parks, park.id);
          return (
            <div key={park.id} className="flex items-center justify-between gap-4 rounded-md border p-3" data-testid={`row-pos-deposits-${park.id}`}>
              <div className="min-w-0">
                <p className="font-medium truncate">{park.name}</p>
                <p className="text-xs text-muted-foreground">{POS_DEPOSITS_SWITCH_LABEL}</p>
              </div>
              <Switch
                checked={on}
                disabled={!mayChange || change.isPending || isLoading}
                onCheckedChange={(next) => change.mutate({ branchId: park.id, on: next })}
                aria-label={`${POS_DEPOSITS_SWITCH_LABEL}: ${park.name}`}
                data-testid={`switch-pos-deposits-${park.id}`}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
