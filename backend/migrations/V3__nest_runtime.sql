-- Durable operational inbox: no customer/card data or raw provider payload is stored here.
CREATE TABLE webhook_inbox (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id),
 attempt_id uuid NOT NULL REFERENCES payment_routes(id), provider varchar(20) NOT NULL,
 event_key varchar(200) NOT NULL, resource_id varchar(200) NOT NULL,
 status varchar(12) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','DONE','FAILED')),
 attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz, claim_token uuid, last_error varchar(100),
 received_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 UNIQUE(provider,tenant_id,event_key)
);
CREATE INDEX webhook_pending ON webhook_inbox(available_at) WHERE status IN ('PENDING','PROCESSING');
GRANT SELECT,INSERT,UPDATE ON webhook_inbox TO split_app;

ALTER TABLE payment_attempts ADD COLUMN creation_token uuid;
ALTER TABLE payment_attempts ADD COLUMN creation_until timestamptz;
ALTER TABLE payment_attempts ADD COLUMN return_path text;
-- REVIEW also blocks a new billing checkout after an ambiguous provider response.
DROP INDEX one_open_billing_attempt;
CREATE UNIQUE INDEX one_open_billing_attempt ON payment_attempts(tenant_id)
 WHERE purpose <> 'DINER' AND status IN ('OPEN','REVIEW');
CREATE INDEX orders_guest_created ON orders(tenant_id,guest_id,created_at DESC);
CREATE INDEX staff_sessions_expiry ON staff_sessions(expires_at);

-- Shared, bounded request windows work across replicas. Keys contain hashes, not IP addresses.
CREATE TABLE request_windows (
 key varchar(100) PRIMARY KEY, starts_at timestamptz NOT NULL, count integer NOT NULL
);
CREATE INDEX request_windows_expiry ON request_windows(starts_at);
GRANT SELECT,INSERT,UPDATE,DELETE ON request_windows TO split_app;
