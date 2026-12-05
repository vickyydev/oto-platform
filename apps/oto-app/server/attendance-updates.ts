import type { Response } from "express";

// Notifications carry no employee data. The browser reads the current day again
// through the normal permission-checked route. Closed tabs release their stream.
const streams = new Map<string, Set<Response>>();

export function openAttendanceStream(tenantId: string, response: Response) {
  let listeners = streams.get(tenantId);
  if (!listeners) streams.set(tenantId, listeners = new Set());
  listeners.add(response);
  response.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "private, no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  response.flushHeaders();
  response.write(": connected\n\n");
  const heartbeat = setInterval(() => response.write(": keepalive\n\n"), 20000);
  heartbeat.unref();
  response.once("close", () => {
    clearInterval(heartbeat);
    listeners.delete(response);
    if (!listeners.size) streams.delete(tenantId);
  });
}

export function attendanceChanged(tenantId: string) {
  for (const response of streams.get(tenantId) ?? []) {
    response.write("event: changed\ndata: {}\n\n");
  }
}
