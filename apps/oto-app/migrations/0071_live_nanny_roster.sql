-- Delivered only after the schedule write commits. The signal contains no staff data.
CREATE FUNCTION notify_nanny_roster_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('oto_nanny_roster_changed', '');
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER nanny_roster_assignments_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE
  ON schedule_assignments FOR EACH STATEMENT EXECUTE FUNCTION notify_nanny_roster_change();
--> statement-breakpoint
CREATE TRIGGER nanny_roster_shift_rows_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE
  ON schedule_shift_rows FOR EACH STATEMENT EXECUTE FUNCTION notify_nanny_roster_change();
--> statement-breakpoint
CREATE TRIGGER nanny_roster_shift_roles_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE
  ON schedule_shift_row_roles FOR EACH STATEMENT EXECUTE FUNCTION notify_nanny_roster_change();
--> statement-breakpoint
CREATE TRIGGER nanny_roster_groups_changed AFTER UPDATE OR DELETE
  ON shift_groups FOR EACH STATEMENT EXECUTE FUNCTION notify_nanny_roster_change();
--> statement-breakpoint
CREATE TRIGGER nanny_roster_roles_changed AFTER UPDATE OR DELETE
  ON roles FOR EACH STATEMENT EXECUTE FUNCTION notify_nanny_roster_change();
--> statement-breakpoint
CREATE TRIGGER nanny_roster_departments_changed AFTER UPDATE OR DELETE
  ON departments FOR EACH STATEMENT EXECUTE FUNCTION notify_nanny_roster_change();
