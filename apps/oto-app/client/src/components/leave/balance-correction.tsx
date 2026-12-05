import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, queryClient } from "@/lib/queryClient";

export function BalanceCorrection({employeeId, balance}: {employeeId: string; balance: {leaveTypeId: string; name: string; code: string; balance: number; isActive?: boolean}}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [id, setId] = useState("");
  const request = useMutation({
    mutationFn: () => apiRequest("POST", `/api/leave-balance-requests/employee/${employeeId}`, {
      id, leaveTypeId: balance.leaveTypeId, original: balance.balance, requested: Number(value), reason,
    }),
    onSuccess: () => setOpen(false),
    onError: () => queryClient.invalidateQueries({queryKey:[`/api/employees/${employeeId}/leave-balances-dynamic`]}),
  });
  if (balance.isActive === false || !["ANNUAL","SICK","BUSINESS","CHANGE_DAY_OFF"].includes(balance.code)) return null;
  if (!open) return <div><Button type="button" variant="outline" size="sm" onClick={() => {
    setId(crypto.randomUUID()); setValue(String(balance.balance)); setReason(""); request.reset(); setOpen(true);
  }}>Request correction</Button>{request.isSuccess && <p role="status">Sent for admin review</p>}</div>;
  return <div className="grid w-full gap-2 rounded-md border p-3">
    <label className="text-sm">Requested {balance.name} balance (days)<Input type="number" step="0.01" value={value} onChange={e => setValue(e.target.value)} /></label>
    <label className="text-sm">Reason<Input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
    {request.error && <p role="alert" className="text-sm text-destructive">{request.error.message}</p>}
    <div className="flex gap-2"><Button type="button" size="sm" disabled={request.isPending || !reason.trim() || !value || Number(value) === balance.balance} onClick={() => request.mutate()}>Send to admin</Button>
    <Button type="button" size="sm" variant="ghost" disabled={request.isPending} onClick={() => setOpen(false)}>Cancel</Button></div>
  </div>;
}

export function BalanceDecision({id}: {id: string}) {
  const decision = useMutation({
    mutationFn: (value: "approved" | "rejected") => apiRequest("POST", `/api/leave-balance-requests/${id}/decision`, {decision:value}),
    onSuccess: () => queryClient.invalidateQueries({predicate: q => {
      const key = q.queryKey[0];
      return typeof key === "string" && (key.startsWith("/api/notifications") || key.endsWith("/leave-balances-dynamic"));
    }}),
  });
  return <div className="mt-2 flex flex-wrap gap-2" onClick={e => e.stopPropagation()}>
    <Button type="button" size="sm" disabled={decision.isPending || decision.isSuccess} onClick={() => decision.mutate("approved")}>Approve</Button>
    <Button type="button" size="sm" variant="outline" disabled={decision.isPending || decision.isSuccess} onClick={() => decision.mutate("rejected")}>Reject</Button>
    {decision.error && <p role="alert" className="text-sm text-destructive">{decision.error.message}</p>}
  </div>;
}
