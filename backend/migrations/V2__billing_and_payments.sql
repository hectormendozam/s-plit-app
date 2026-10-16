CREATE TABLE billing_accounts (
 tenant_id uuid PRIMARY KEY REFERENCES restaurants(id),
 paid_until timestamptz, activated_at timestamptz,
 terms_version varchar(30) NOT NULL, consent_at timestamptz NOT NULL DEFAULT now()
);
-- Only the opaque routing identifier is outside RLS so verified callbacks can resolve a tenant.
CREATE TABLE payment_routes (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id),
 provider varchar(20) NOT NULL CHECK(provider IN ('stripe','mercadopago'))
);
CREATE TABLE payment_attempts (
 id uuid PRIMARY KEY REFERENCES payment_routes(id), tenant_id uuid NOT NULL REFERENCES restaurants(id),
 order_id uuid, purpose varchar(20) NOT NULL CHECK(purpose IN ('DINER','SAAS_SETUP','SAAS_RENEWAL')),
 amount integer NOT NULL CHECK(amount > 0), currency varchar(3) NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 provider varchar(20) NOT NULL CHECK(provider IN ('stripe','mercadopago')),
 merchant varchar(100) NOT NULL, status varchar(20) NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','PAID','REVIEW')),
 provider_id varchar(200), checkout_url text, transaction_id varchar(200),
 created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz,
 UNIQUE(provider,merchant,transaction_id), FOREIGN KEY(tenant_id,order_id) REFERENCES orders(tenant_id,id),
 CHECK ((purpose='DINER') = (order_id IS NOT NULL))
);
CREATE UNIQUE INDEX one_diner_attempt ON payment_attempts(tenant_id,order_id) WHERE purpose='DINER';
CREATE UNIQUE INDEX one_open_billing_attempt ON payment_attempts(tenant_id) WHERE purpose<>'DINER' AND status='OPEN';
CREATE TABLE payment_events (
 tenant_id uuid NOT NULL REFERENCES restaurants(id), provider varchar(20) NOT NULL,
 event_id varchar(200) NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,provider,event_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['billing_accounts','payment_attempts','payment_events'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON billing_accounts,payment_attempts TO split_app;
GRANT SELECT,INSERT ON payment_routes,payment_events TO split_app;
