-- SCRUM-1120. Workshop guest counts and names are entered in HR. Give each
-- guest a stable roster row for the existing POS check-in operation.
CREATE FUNCTION sync_workshop_booking_roster(b studio_event_bookings, sync_arrival boolean)
RETURNS void LANGUAGE plpgsql SET search_path = otoapp, pg_catalog AS $$
DECLARE
  ev core_events%ROWTYPE;
  guest record;
  retained uuid[] := '{}';
  guest_id uuid;
  guest_name text;
  guest_owned boolean;
BEGIN
  SELECT * INTO ev FROM core_events WHERE id = b.event_id AND event_type = 'workshop';
  IF NOT FOUND THEN RETURN; END IF;
  FOR guest IN
    SELECT kind, n, nullif(trim(names[n]), '') AS name
    FROM (VALUES
      ('Child', b.kids_count, regexp_split_to_array(coalesce(b.kid_names, ''), E'\r?\n')),
      ('Adult', b.adults_count, regexp_split_to_array(coalesce(b.adult_names, ''), E'\r?\n'))
    ) AS groups(kind, qty, names)
    CROSS JOIN LATERAL generate_series(1, qty) AS slots(n)
  LOOP
    guest_name := coalesce(guest.name, b.booking_name || ' — ' || guest.kind || ' ' || guest.n);
    -- Keep the guest's actual arrival when HR reorders the list of names.
    SELECT a.id, a.created_by = 'hr-workshop-booking' INTO guest_id, guest_owned FROM event_attendees a
      WHERE a.booking_id = b.id AND a.event_id = ev.id AND a.tenant_id = ev.tenant_id
        AND a.child_full_name = guest_name AND NOT (a.id = ANY(retained))
        AND ((a.created_by = 'hr-workshop-booking' AND a.notes = guest.kind || ' guest')
          OR (guest.name IS NOT NULL AND a.created_by IS DISTINCT FROM 'hr-workshop-booking'))
      ORDER BY (a.created_by = 'hr-workshop-booking') DESC NULLS LAST, a.id LIMIT 1;
    IF guest_id IS NOT NULL AND guest_owned IS NOT TRUE THEN
      retained := array_append(retained, guest_id);
      CONTINUE;
    END IF;
    IF guest_id IS NULL THEN guest_id := gen_random_uuid(); END IF;
    retained := array_append(retained, guest_id);
    INSERT INTO event_attendees(id, tenant_id, event_id, booking_id, child_full_name,
      parent_name, parent_phone, notes, source, created_by)
    VALUES (guest_id, ev.tenant_id, ev.id, b.id,
      guest_name,
      b.booking_name, b.whatsapp_phone, guest.kind || ' guest', 'otoapp', 'hr-workshop-booking')
    ON CONFLICT (id) DO UPDATE SET
      booking_id = excluded.booking_id, child_full_name = excluded.child_full_name,
      parent_name = excluded.parent_name, parent_phone = excluded.parent_phone, updated_at = now();
  END LOOP;
  -- Preserve a recorded arrival even when HR removes that guest from the group.
  DELETE FROM event_attendees a WHERE a.booking_id = b.id AND a.created_by = 'hr-workshop-booking'
    AND NOT (a.id = ANY(retained))
    AND NOT EXISTS (SELECT 1 FROM event_attendee_checkins c WHERE c.attendee_id = a.id AND c.status <> 'waiting');

  IF NOT sync_arrival AND b.arrived AND EXISTS (
    SELECT 1 FROM unnest(retained) AS guests(id) WHERE NOT EXISTS (
      SELECT 1 FROM event_attendee_checkins c WHERE c.attendee_id = guests.id
        AND c.attendance_date = ev.event_date::date AND c.status <> 'waiting'
    )
  ) THEN
    UPDATE studio_event_bookings SET arrived = false, arrived_at = NULL WHERE id = b.id;
  END IF;
  IF sync_arrival AND b.arrived THEN
    INSERT INTO event_attendee_checkins(tenant_id, event_id, attendee_id, attendance_date, status, checked_in_at)
    SELECT ev.tenant_id, ev.id, id, ev.event_date::date, 'checked_in', coalesce(b.arrived_at, now())
    FROM unnest(retained) AS guests(id)
    ON CONFLICT ON CONSTRAINT uq_event_attendee_checkins_attendee_date
    DO UPDATE SET status = 'checked_in', checked_in_at = excluded.checked_in_at, updated_at = now()
      WHERE event_attendee_checkins.status = 'waiting';
  ELSIF sync_arrival AND NOT b.arrived THEN
    UPDATE event_attendee_checkins SET status = 'waiting', checked_in_at = NULL,
      checked_in_by = NULL, checkin_ref = NULL, updated_at = now()
    WHERE attendee_id = ANY(retained) AND attendance_date = ev.event_date::date AND status = 'checked_in';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION workshop_booking_roster_changed() RETURNS trigger LANGUAGE plpgsql SET search_path = otoapp, pg_catalog AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    DELETE FROM event_attendees a WHERE a.booking_id = OLD.id AND a.created_by = 'hr-workshop-booking'
      AND NOT EXISTS (SELECT 1 FROM event_attendee_checkins c WHERE c.attendee_id = a.id AND c.status <> 'waiting');
    RETURN OLD;
  END IF;
  PERFORM sync_workshop_booking_roster(NEW, CASE WHEN TG_OP = 'INSERT' THEN NEW.arrived
                                                 ELSE NEW.arrived IS DISTINCT FROM OLD.arrived END);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER workshop_booking_roster_write AFTER INSERT OR UPDATE OF booking_name, whatsapp_phone,
  kids_count, adults_count, kid_names, adult_names, arrived ON studio_event_bookings
FOR EACH ROW EXECUTE FUNCTION workshop_booking_roster_changed();
--> statement-breakpoint
CREATE TRIGGER workshop_booking_roster_delete BEFORE DELETE ON studio_event_bookings
FOR EACH ROW EXECUTE FUNCTION workshop_booking_roster_changed();
--> statement-breakpoint
CREATE FUNCTION workshop_guest_arrived() RETURNS trigger LANGUAGE plpgsql SET search_path = otoapp, pg_catalog AS $$
DECLARE
  group_id uuid;
  all_arrived boolean;
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  SELECT a.booking_id INTO group_id FROM event_attendees a JOIN core_events e ON e.id = a.event_id
    WHERE a.id = NEW.attendee_id AND e.event_type = 'workshop' AND e.tenant_id = a.tenant_id
      AND NEW.attendance_date = e.event_date::date;
  IF group_id IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM studio_event_bookings WHERE id = group_id FOR UPDATE;
  SELECT bool_and(coalesce(c.status <> 'waiting', false)) INTO all_arrived
    FROM event_attendees a LEFT JOIN event_attendee_checkins c ON c.attendee_id = a.id
      AND c.attendance_date = NEW.attendance_date
    WHERE a.booking_id = group_id;
  UPDATE studio_event_bookings SET arrived = all_arrived,
    arrived_at = CASE WHEN all_arrived THEN coalesce(arrived_at, now()) END, updated_at = now()
    WHERE id = group_id AND arrived IS DISTINCT FROM all_arrived;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
SELECT sync_workshop_booking_roster(b, b.arrived)
FROM studio_event_bookings b JOIN core_events e ON e.id = b.event_id
WHERE e.event_type = 'workshop';
--> statement-breakpoint
CREATE TRIGGER workshop_guest_arrival AFTER INSERT OR UPDATE OF status ON event_attendee_checkins
FOR EACH ROW EXECUTE FUNCTION workshop_guest_arrived();
