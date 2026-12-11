-- The station row drives box configuration. Occupancy has its own lock and row.
CREATE TABLE "core"."station_seat" (
  "station_id" uuid PRIMARY KEY CONSTRAINT "station_seat_station_id_station_id_fk" REFERENCES "core"."station"("id") ON DELETE CASCADE,
  "session_id" uuid NOT NULL CONSTRAINT "station_seat_session_id_session_id_fk" REFERENCES "core"."session"("id") ON DELETE CASCADE,
  "since" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "station_seat_session_idx" ON "core"."station_seat" ("session_id");
--> statement-breakpoint
ALTER TABLE "core"."session" ADD COLUMN "previous_locked_session_id" uuid
  CONSTRAINT "session_previous_locked_session_id_session_id_fk" REFERENCES "core"."session"("id") ON DELETE SET NULL, ADD COLUMN "station_displacement" jsonb;
--> statement-breakpoint
CREATE INDEX "session_previous_locked_idx" ON "core"."session" ("previous_locked_session_id");
--> statement-breakpoint
-- Seed the current screen deterministically. A lock or idle screen remains eligible.
INSERT INTO core.station_seat (station_id, session_id, since)
SELECT DISTINCT ON (s.station_id) s.station_id, s.id, now()
FROM core.session s JOIN core.account a ON a.id = s.account_id
JOIN core.station t ON t.id = s.station_id AND t.branch_id = s.branch_id
 AND t.operator_id = coalesce(s.operator_override, a.operator_id)
WHERE s.revoked_at IS NULL AND s.expires_at > now() AND s.class = 'staff'
 AND t.kind = 'till' AND a.status = 'active' AND t.archived_at IS NULL
ORDER BY s.station_id, s.last_seen_at DESC, s.created_at DESC, s.id;
--> statement-breakpoint
UPDATE core.session s SET station_id = NULL,
 station_displacement = jsonb_build_object('stationId', t.id, 'operatorId', t.operator_id,
 'branchId', t.branch_id, 'name', coalesce(e.name, 'Staff member'), 'since', seat.since)
FROM core.station_seat seat JOIN core.station t ON t.id = seat.station_id
JOIN core.session holder ON holder.id = seat.session_id
JOIN core.account a ON a.id = holder.account_id LEFT JOIN core.employee e ON e.id = a.employee_id
WHERE s.station_id = seat.station_id AND s.id <> seat.session_id AND s.class = 'staff'
 AND s.revoked_at IS NULL AND s.expires_at > now();
