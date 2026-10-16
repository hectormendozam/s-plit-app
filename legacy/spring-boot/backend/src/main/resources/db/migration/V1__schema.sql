CREATE TABLE restaurants (
 id uuid PRIMARY KEY, slug varchar(60) UNIQUE NOT NULL, name varchar(100) NOT NULL,
 tagline varchar(160) NOT NULL, primary_color varchar(7) NOT NULL DEFAULT '#df653e',
 background_color varchar(7) NOT NULL DEFAULT '#faf7f1', logo_text varchar(8) NOT NULL DEFAULT 'L',
 accepting_orders boolean NOT NULL DEFAULT true
);
CREATE TABLE staff_accounts (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), email varchar(160) NOT NULL,
 name varchar(100) NOT NULL, password_hash varchar(100) NOT NULL, role varchar(12) NOT NULL CHECK (role IN ('ADMIN','KITCHEN')),
 UNIQUE (tenant_id, email)
);
CREATE TABLE staff_sessions (
 token_hash varchar(64) PRIMARY KEY, staff_id uuid NOT NULL REFERENCES staff_accounts(id), expires_at timestamptz NOT NULL
);
CREATE TABLE products (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), name varchar(100) NOT NULL,
 description varchar(300) NOT NULL, category varchar(40) NOT NULL, price integer NOT NULL CHECK (price > 0 AND price <= 10000000),
 image varchar(100) NOT NULL DEFAULT 'tacos', available boolean NOT NULL DEFAULT true,
 featured boolean NOT NULL DEFAULT false, UNIQUE (tenant_id, id)
);
CREATE TABLE dining_tables (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), number integer NOT NULL CHECK (number BETWEEN 1 AND 999),
 seats integer NOT NULL DEFAULT 4 CHECK (seats BETWEEN 1 AND 30), qr_token uuid NOT NULL UNIQUE,
 active boolean NOT NULL DEFAULT true, UNIQUE (tenant_id, id), UNIQUE (tenant_id, number)
);
CREATE TABLE guest_sessions (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), table_id uuid NOT NULL,
 token_hash varchar(64) UNIQUE NOT NULL, expires_at timestamptz NOT NULL,
 UNIQUE (tenant_id, id), FOREIGN KEY (tenant_id, table_id) REFERENCES dining_tables(tenant_id,id)
);
CREATE SEQUENCE order_number_seq START 1041;
CREATE TABLE orders (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), number integer NOT NULL DEFAULT nextval('order_number_seq'),
 guest_id uuid NOT NULL, table_id uuid NOT NULL, guest_name varchar(60) NOT NULL, notes varchar(240) NOT NULL DEFAULT '',
 status varchar(25) NOT NULL CHECK (status IN ('PAYMENT_PENDING','SENT_TO_BAR','PREPARING','READY','COMPLETED','CANCELLED')),
 payment_status varchar(25) NOT NULL CHECK (payment_status IN ('PENDING','PAID','FAILED','REFUNDED')),
 subtotal integer NOT NULL CHECK (subtotal >= 0), tip integer NOT NULL CHECK (tip >= 0), total integer NOT NULL CHECK (total = subtotal + tip),
 currency varchar(3) NOT NULL DEFAULT 'MXN', request_key uuid NOT NULL, request_hash varchar(64) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (tenant_id,id), UNIQUE (tenant_id,guest_id,request_key),
 FOREIGN KEY (tenant_id,guest_id) REFERENCES guest_sessions(tenant_id,id),
 FOREIGN KEY (tenant_id,table_id) REFERENCES dining_tables(tenant_id,id)
);
CREATE TABLE order_items (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), order_id uuid NOT NULL,
 product_id uuid NOT NULL, name varchar(100) NOT NULL, unit_price integer NOT NULL CHECK (unit_price > 0),
 quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
 FOREIGN KEY (tenant_id,order_id) REFERENCES orders(tenant_id,id),
 FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id)
);
CREATE TABLE order_events (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES restaurants(id), order_id uuid NOT NULL,
 event varchar(40) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (tenant_id,order_id) REFERENCES orders(tenant_id,id)
);
CREATE INDEX orders_tenant_created ON orders (tenant_id, created_at DESC);
CREATE INDEX orders_tenant_status ON orders (tenant_id,status);
CREATE INDEX order_items_order ON order_items (tenant_id,order_id);
CREATE INDEX events_order ON order_events (tenant_id,order_id);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['products','dining_tables','guest_sessions','orders','order_items','order_events'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO split_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON restaurants,staff_accounts,staff_sessions,products,dining_tables,guest_sessions,orders,order_items,order_events TO split_app;
GRANT USAGE,SELECT ON SEQUENCE order_number_seq TO split_app;
