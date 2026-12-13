-- 0001_init: esquema completo, multi-tenant con RLS, ledger inmutable.
-- La app debe conectarse con un rol NO propietario (app_user). RLS no se aplica al propietario.

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN CREATE ROLE app_user NOLOGIN; END IF;
END $$;
DO $$ BEGIN GRANT app_user TO CURRENT_USER; EXCEPTION WHEN OTHERS THEN NULL; END $$;

CREATE TYPE shop_status AS ENUM ('TRIAL','ACTIVE','PENDING_PAYMENT','SUSPENDED','EXPIRED');
CREATE TYPE member_role AS ENUM ('OWNER','CASHIER');
CREATE TYPE subscription_kind AS ENUM ('TRIAL','PAID','EXTENSION');
CREATE TYPE global_role AS ENUM ('SUPER_ADMIN','STAFF');
CREATE TYPE card_status AS ENUM ('ACTIVE','BLOCKED');
CREATE TYPE session_subject AS ENUM ('USER','CUSTOMER');

CREATE TABLE plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  price_pyg integer NOT NULL DEFAULT 0 CHECK (price_pyg >= 0),
  max_customers integer, max_cashiers integer, max_programs integer,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,60}$'),
  name text NOT NULL,
  status shop_status NOT NULL DEFAULT 'TRIAL',
  access_until timestamptz,
  plan_id uuid REFERENCES plans(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  global_role global_role NOT NULL DEFAULT 'STAFF',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

CREATE TABLE shop_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role member_role NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, user_id)
);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL UNIQUE CHECK (phone ~ '^5959[0-9]{8}$'),
  pin_hash text NOT NULL,
  blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  plan_id uuid REFERENCES plans(id),
  kind subscription_kind NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  amount_pyg integer NOT NULL CHECK (amount_pyg >= 0),
  method text NOT NULL,
  period_start timestamptz, period_end timestamptz,
  registered_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  name text NOT NULL,
  display_name text NOT NULL,
  logo_url text, card_image_url text,
  primary_color text NOT NULL DEFAULT '#b45309' CHECK (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  secondary_color text NOT NULL DEFAULT '#fef3c7' CHECK (secondary_color ~ '^#[0-9a-fA-F]{6}$'),
  description text, welcome_text text, terms text,
  total_stamps integer NOT NULL CHECK (total_stamps BETWEEN 1 AND 50),
  reveal_rewards boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, shop_id)
);

CREATE TABLE rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  program_id uuid NOT NULL,
  name text NOT NULL, description text, image_url text, redeem_conditions text,
  stamps_required integer NOT NULL CHECK (stamps_required >= 1),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, shop_id),
  FOREIGN KEY (program_id, shop_id) REFERENCES programs(id, shop_id)
);

CREATE TABLE cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  program_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES customers(id),
  public_code text NOT NULL UNIQUE,
  stamps_current integer NOT NULL DEFAULT 0 CHECK (stamps_current >= 0),
  cycle integer NOT NULL DEFAULT 1,
  status card_status NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, customer_id),
  UNIQUE (id, shop_id, customer_id),
  FOREIGN KEY (program_id, shop_id) REFERENCES programs(id, shop_id)
);

CREATE TABLE stamp_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  card_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  staff_id uuid NOT NULL REFERENCES users(id),
  delta integer NOT NULL CHECK (delta <> 0 AND delta BETWEEN -10 AND 10),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, idempotency_key),
  FOREIGN KEY (card_id, shop_id, customer_id) REFERENCES cards(id, shop_id, customer_id)
);
CREATE INDEX stamp_ledger_card_idx ON stamp_ledger (card_id, created_at DESC);
CREATE INDEX stamp_ledger_shop_idx ON stamp_ledger (shop_id, created_at DESC);

CREATE TABLE redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  card_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  reward_id uuid NOT NULL,
  staff_id uuid NOT NULL REFERENCES users(id),
  cycle integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (card_id, reward_id, cycle),
  FOREIGN KEY (card_id, shop_id, customer_id) REFERENCES cards(id, shop_id, customer_id),
  FOREIGN KEY (reward_id, shop_id) REFERENCES rewards(id, shop_id)
);

CREATE TABLE qr_token_uses (
  jti text PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES shops(id),
  card_id uuid NOT NULL REFERENCES cards(id),
  used_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shop_qr (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  code text NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid REFERENCES shops(id),
  actor_type text NOT NULL CHECK (actor_type IN ('SUPER_ADMIN','STAFF','CUSTOMER','SYSTEM')),
  actor_id uuid,
  action text NOT NULL,
  entity text, entity_id uuid,
  before jsonb, after jsonb, ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_shop_idx ON audit_logs (shop_id, created_at DESC);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid REFERENCES shops(id),
  customer_id uuid REFERENCES customers(id),
  type text NOT NULL, body text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Sesiones del servidor (revocables) e intentos de login (rate limit). Solo las usa el backend.
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type session_subject NOT NULL,
  subject_id uuid NOT NULL,
  shop_id uuid REFERENCES shops(id),
  ip text, user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_subject_idx ON sessions (subject_type, subject_id);

CREATE TABLE auth_attempts (
  id bigserial PRIMARY KEY,
  bucket text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_attempts_idx ON auth_attempts (bucket, created_at DESC);

-- Registros inmutables
CREATE FUNCTION prevent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'La tabla % es de solo inserción', TG_TABLE_NAME USING ERRCODE = '42501'; END $$;
CREATE TRIGGER stamp_ledger_immutable BEFORE UPDATE OR DELETE ON stamp_ledger FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
CREATE TRIGGER redemptions_immutable BEFORE UPDATE OR DELETE ON redemptions FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
CREATE TRIGGER qr_uses_immutable BEFORE UPDATE OR DELETE ON qr_token_uses FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

-- Contexto de la petición (lo fija el backend por transacción con set_config)
CREATE FUNCTION app_is_super() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.role', true), '') = 'SUPER_ADMIN' $$;
CREATE FUNCTION app_shop_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.shop_id', true), '')::uuid $$;
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app_customer_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.customer_id', true), '')::uuid $$;
CREATE FUNCTION app_is_owner() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.member_role', true), '') = 'OWNER' $$;

-- Estado de suscripción aplicado también en la base: comercio suspendido/vencido no puede escribir.
CREATE FUNCTION shop_is_writable(p_shop uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM shops s WHERE s.id = p_shop AND s.status IN ('TRIAL','ACTIVE')
                 AND (s.access_until IS NULL OR s.access_until > now()))
$$;

-- Funciones de autenticación (acceden a hashes sin exponerlos a app_user)
CREATE FUNCTION auth_find_user(p_email text) RETURNS TABLE (id uuid, name text, password_hash text, global_role global_role, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.name, u.password_hash, u.global_role, u.active FROM users u WHERE lower(u.email) = lower(p_email) $$;

CREATE FUNCTION auth_memberships(p_user uuid) RETURNS TABLE (shop_id uuid, shop_name text, member_role member_role, shop_status shop_status)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m.shop_id, s.name, m.role, s.status FROM shop_members m JOIN shops s ON s.id = m.shop_id
  WHERE m.user_id = p_user AND m.active ORDER BY s.name $$;

CREATE FUNCTION auth_find_customer(p_phone text) RETURNS TABLE (id uuid, name text, pin_hash text, blocked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id, c.name, c.pin_hash, c.blocked FROM customers c WHERE c.phone = p_phone $$;

CREATE FUNCTION auth_create_customer(p_name text, p_phone text, p_pin_hash text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO customers (name, phone, pin_hash) VALUES (p_name, p_phone, p_pin_hash) RETURNING id $$;

-- Validación de sesión en cada petición: revocación, usuario activo, membresía activa, cliente no bloqueado.
CREATE FUNCTION auth_validate_session(p_sid uuid) RETURNS TABLE (subject_type session_subject, subject_id uuid, shop_id uuid, global_role global_role, member_role member_role)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.subject_type, s.subject_id, s.shop_id, u.global_role, m.role
  FROM sessions s
  LEFT JOIN users u ON s.subject_type = 'USER' AND u.id = s.subject_id
  LEFT JOIN shop_members m ON m.user_id = s.subject_id AND m.shop_id = s.shop_id AND m.active
  LEFT JOIN customers c ON s.subject_type = 'CUSTOMER' AND c.id = s.subject_id
  WHERE s.id = p_sid AND s.revoked_at IS NULL AND s.expires_at > now()
    AND ((s.subject_type = 'USER' AND u.active AND (u.global_role = 'SUPER_ADMIN' OR s.shop_id IS NULL OR m.role IS NOT NULL))
      OR (s.subject_type = 'CUSTOMER' AND c.id IS NOT NULL AND NOT c.blocked)) $$;

-- Datos públicos del comercio a partir del QR del local (no entrega sellos)
CREATE FUNCTION public_shop_by_code(p_code text) RETURNS TABLE (shop_id uuid, shop_name text, shop_slug text, writable boolean, program_id uuid, program_name text, primary_color text, secondary_color text, logo_url text, welcome_text text, terms text, total_stamps integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id, s.name, s.slug, shop_is_writable(s.id), p.id, p.name, p.primary_color, p.secondary_color, p.logo_url, p.welcome_text, p.terms, p.total_stamps
  FROM shop_qr q JOIN shops s ON s.id = q.shop_id
  JOIN programs p ON p.shop_id = s.id AND p.active
  WHERE q.code = p_code AND q.active ORDER BY p.created_at LIMIT 1 $$;

-- RLS
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE stamp_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_token_uses ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_qr ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY shops_super ON shops FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
CREATE POLICY shops_read ON shops FOR SELECT USING (id = app_shop_id()
  OR EXISTS (SELECT 1 FROM cards c WHERE c.shop_id = shops.id AND c.customer_id = app_customer_id()));

CREATE POLICY users_read ON users FOR SELECT USING (app_is_super() OR id = app_user_id());
CREATE POLICY users_super ON users FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());

CREATE POLICY members_read ON shop_members FOR SELECT USING (app_is_super() OR shop_id = app_shop_id() OR user_id = app_user_id());
CREATE POLICY members_write ON shop_members FOR ALL USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()))
  WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner() AND shop_is_writable(shop_id)));

CREATE POLICY customers_read ON customers FOR SELECT USING (app_is_super() OR id = app_customer_id()
  OR EXISTS (SELECT 1 FROM cards c WHERE c.customer_id = customers.id AND c.shop_id = app_shop_id()));
CREATE POLICY customers_update ON customers FOR UPDATE USING (app_is_super() OR id = app_customer_id()) WITH CHECK (app_is_super() OR id = app_customer_id());

CREATE POLICY subs_read ON subscriptions FOR SELECT USING (app_is_super() OR shop_id = app_shop_id());
CREATE POLICY subs_super ON subscriptions FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
CREATE POLICY pay_read ON payments FOR SELECT USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()));
CREATE POLICY pay_super ON payments FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());

CREATE POLICY programs_read ON programs FOR SELECT USING (app_is_super() OR shop_id = app_shop_id()
  OR EXISTS (SELECT 1 FROM cards c WHERE c.program_id = programs.id AND c.customer_id = app_customer_id()));
CREATE POLICY programs_write ON programs FOR ALL USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()))
  WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner() AND shop_is_writable(shop_id)));

CREATE POLICY rewards_read ON rewards FOR SELECT USING (app_is_super() OR shop_id = app_shop_id()
  OR EXISTS (SELECT 1 FROM cards c WHERE c.program_id = rewards.program_id AND c.customer_id = app_customer_id()));
CREATE POLICY rewards_write ON rewards FOR ALL USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()))
  WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner() AND shop_is_writable(shop_id)));

CREATE POLICY shopqr_read ON shop_qr FOR SELECT USING (app_is_super() OR shop_id = app_shop_id());
CREATE POLICY shopqr_write ON shop_qr FOR ALL USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()))
  WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner() AND shop_is_writable(shop_id)));

CREATE POLICY cards_read ON cards FOR SELECT USING (app_is_super() OR shop_id = app_shop_id() OR customer_id = app_customer_id());
CREATE POLICY cards_insert ON cards FOR INSERT WITH CHECK (
  app_is_super()
  OR (shop_id = app_shop_id() AND shop_is_writable(shop_id))
  OR (customer_id = app_customer_id() AND stamps_current = 0 AND cycle = 1 AND status = 'ACTIVE' AND shop_is_writable(shop_id)));
CREATE POLICY cards_update ON cards FOR UPDATE USING (app_is_super() OR shop_id = app_shop_id())
  WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND shop_is_writable(shop_id)));

CREATE POLICY ledger_read ON stamp_ledger FOR SELECT USING (app_is_super() OR shop_id = app_shop_id() OR customer_id = app_customer_id());
CREATE POLICY ledger_insert ON stamp_ledger FOR INSERT WITH CHECK (
  staff_id = app_user_id() AND (app_is_super() OR (shop_id = app_shop_id() AND shop_is_writable(shop_id))));

CREATE POLICY redeem_read ON redemptions FOR SELECT USING (app_is_super() OR shop_id = app_shop_id() OR customer_id = app_customer_id());
CREATE POLICY redeem_insert ON redemptions FOR INSERT WITH CHECK (
  staff_id = app_user_id() AND (app_is_super() OR (shop_id = app_shop_id() AND shop_is_writable(shop_id))));

CREATE POLICY qruses_read ON qr_token_uses FOR SELECT USING (app_is_super() OR shop_id = app_shop_id());
CREATE POLICY qruses_insert ON qr_token_uses FOR INSERT WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND shop_is_writable(shop_id)));

CREATE POLICY audit_read ON audit_logs FOR SELECT USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()));
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (
  app_is_super() OR (shop_id IS NOT NULL AND shop_id = app_shop_id())
  OR (actor_type = 'CUSTOMER' AND actor_id = app_customer_id()));

CREATE POLICY notif_read ON notifications FOR SELECT USING (app_is_super() OR customer_id = app_customer_id() OR (shop_id = app_shop_id() AND customer_id IS NULL));
CREATE POLICY notif_write ON notifications FOR ALL USING (app_is_super() OR customer_id = app_customer_id() OR shop_id = app_shop_id())
  WITH CHECK (app_is_super() OR shop_id = app_shop_id());

-- Permisos del rol de la aplicación (nunca puede leer password_hash ni pin_hash)
GRANT SELECT ON plans TO app_user;
GRANT SELECT, INSERT, UPDATE ON shops, shop_members, subscriptions, payments, programs, rewards, shop_qr, cards, notifications TO app_user;
GRANT SELECT (id, email, name, global_role, active, created_at) ON users TO app_user;
GRANT SELECT (id, name, phone, blocked, created_at) ON customers TO app_user;
GRANT UPDATE (name) ON customers TO app_user;
GRANT SELECT, INSERT ON stamp_ledger, redemptions, qr_token_uses, audit_logs TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, auth_attempts TO app_user;
GRANT USAGE, SELECT ON SEQUENCE auth_attempts_id_seq TO app_user;
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_memberships(uuid), auth_find_customer(text), auth_create_customer(text,text,text),
  auth_validate_session(uuid), public_shop_by_code(text), shop_is_writable(uuid),
  app_is_super(), app_shop_id(), app_user_id(), app_customer_id(), app_is_owner() TO app_user;
