-- Production HR receives this table ahead of the standard release sequence.
CREATE TABLE IF NOT EXISTS advisor_accountant_grants (
  user_id varchar PRIMARY KEY CONSTRAINT advisor_accountant_grants_user_id_users_id_fk
    REFERENCES users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL CONSTRAINT advisor_accountant_grants_tenant_id_tenants_id_fk
    REFERENCES tenants(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
