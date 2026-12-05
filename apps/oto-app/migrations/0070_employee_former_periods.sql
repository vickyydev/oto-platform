-- The live profile owns the former period. Historical HR data and the recovery
-- image stay in the database; the UI selects only the named fields it needs.
CREATE TABLE IF NOT EXISTS employee_former_periods (
  former_employee_id varchar PRIMARY KEY,
  employee_id varchar NOT NULL CONSTRAINT employee_former_periods_employee_id_employees_id_fk REFERENCES employees(id) ON DELETE RESTRICT,
  tenant_id uuid NOT NULL CONSTRAINT employee_former_periods_tenant_id_tenants_id_fk REFERENCES tenants(id),
  start_date date NOT NULL,
  last_working_day date NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  original_profile jsonb NOT NULL,
  frozen_rows jsonb NOT NULL,
  transferred_rows jsonb NOT NULL,
  contract_states jsonb NOT NULL,
  offboarding_states jsonb NOT NULL,
  CONSTRAINT employee_former_periods_dates_check CHECK (employee_id <> former_employee_id AND start_date <= last_working_day)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS employee_former_periods_employee_idx
  ON employee_former_periods (tenant_id, employee_id);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_former_employment_record() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM employee_former_periods p WHERE p.employee_id = OLD.employee_id
      AND (p.transferred_rows -> TG_TABLE_NAME) ? OLD.id::text) THEN
    RAISE EXCEPTION 'This record belongs to a locked former employment period';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['contract_instances','employee_offboarding','offboarding_checklist','employee_letters'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER protect_former_employment BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_former_employment_record()', tbl);
  END LOOP;
END;
$$;
