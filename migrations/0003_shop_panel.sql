-- 0003_shop_panel: panel del comercio. Límites de plan, saldo de sellos inmutable, imágenes, cajeros.

-- 1) Imágenes del comercio (logo, tarjeta, premios). Se sirven por /api/assets/<id>; solo se aceptan esas rutas.
CREATE TABLE assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) <= 524288),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY assets_read ON assets FOR SELECT USING (app_is_super() OR shop_id = app_shop_id());
CREATE POLICY assets_insert ON assets FOR INSERT WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner() AND shop_is_writable(shop_id)));
GRANT SELECT, INSERT ON assets TO app_user;
CREATE FUNCTION public_asset(p_id uuid) RETURNS TABLE (mime text, bytes bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT a.mime, a.bytes FROM assets a WHERE a.id = p_id $$;
GRANT EXECUTE ON FUNCTION public_asset(uuid) TO app_user;

ALTER TABLE programs ADD CONSTRAINT programs_logo_chk CHECK (logo_url IS NULL OR logo_url ~ '^/api/assets/[0-9a-f-]{36}$');
ALTER TABLE programs ADD CONSTRAINT programs_card_img_chk CHECK (card_image_url IS NULL OR card_image_url ~ '^/api/assets/[0-9a-f-]{36}$');
ALTER TABLE rewards ADD CONSTRAINT rewards_img_chk CHECK (image_url IS NULL OR image_url ~ '^/api/assets/[0-9a-f-]{36}$');

-- 2) Límites del plan aplicados en la base (cajeros, programas, clientes)
CREATE FUNCTION enforce_plan_limit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE lim integer; cnt integer; what text;
BEGIN
  IF TG_TABLE_NAME = 'shop_members' THEN
    IF NEW.role <> 'CASHIER' OR NOT NEW.active THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD.active AND OLD.role = 'CASHIER' THEN RETURN NEW; END IF;
    SELECT p.max_cashiers INTO lim FROM shops s JOIN plans p ON p.id = s.plan_id WHERE s.id = NEW.shop_id;
    SELECT count(*) INTO cnt FROM shop_members WHERE shop_id = NEW.shop_id AND role = 'CASHIER' AND active AND id <> NEW.id;
    what := 'cajeros activos';
  ELSIF TG_TABLE_NAME = 'programs' THEN
    IF NOT NEW.active OR (TG_OP = 'UPDATE' AND OLD.active) THEN RETURN NEW; END IF;
    SELECT p.max_programs INTO lim FROM shops s JOIN plans p ON p.id = s.plan_id WHERE s.id = NEW.shop_id;
    SELECT count(*) INTO cnt FROM programs WHERE shop_id = NEW.shop_id AND active AND id <> NEW.id;
    what := 'programas activos';
  ELSE
    SELECT p.max_customers INTO lim FROM shops s JOIN plans p ON p.id = s.plan_id WHERE s.id = NEW.shop_id;
    SELECT count(*) INTO cnt FROM cards WHERE shop_id = NEW.shop_id;
    what := 'clientes';
  END IF;
  IF lim IS NOT NULL AND cnt >= lim THEN
    RAISE EXCEPTION 'Tu plan permite hasta % %. Para ampliar el límite, contactá al administrador.', lim, what USING ERRCODE = '53400';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER members_plan_limit BEFORE INSERT OR UPDATE OF active, role ON shop_members FOR EACH ROW EXECUTE FUNCTION enforce_plan_limit();
CREATE TRIGGER programs_plan_limit BEFORE INSERT OR UPDATE OF active ON programs FOR EACH ROW EXECUTE FUNCTION enforce_plan_limit();
CREATE TRIGGER cards_plan_limit BEFORE INSERT ON cards FOR EACH ROW EXECUTE FUNCTION enforce_plan_limit();

-- 3) El saldo de sellos solo cambia a través del ledger (nadie puede editarlo directamente)
CREATE FUNCTION apply_stamp_delta() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN UPDATE cards SET stamps_current = stamps_current + NEW.delta WHERE id = NEW.card_id AND shop_id = NEW.shop_id; RETURN NEW; END $$;
CREATE TRIGGER ledger_apply AFTER INSERT ON stamp_ledger FOR EACH ROW EXECUTE FUNCTION apply_stamp_delta();
REVOKE UPDATE ON cards FROM app_user;
GRANT UPDATE (status) ON cards TO app_user;
DROP POLICY cards_update ON cards;
CREATE POLICY cards_update ON cards FOR UPDATE USING (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner()))
  WITH CHECK (app_is_super() OR (shop_id = app_shop_id() AND app_is_owner() AND shop_is_writable(shop_id)));

-- Un cliente bloqueado no recibe sellos ni canjes
DROP POLICY ledger_insert ON stamp_ledger;
CREATE POLICY ledger_insert ON stamp_ledger FOR INSERT WITH CHECK (
  staff_id = app_user_id() AND (app_is_super() OR (shop_id = app_shop_id() AND shop_is_writable(shop_id)))
  AND EXISTS (SELECT 1 FROM cards c WHERE c.id = card_id AND c.status = 'ACTIVE'));
DROP POLICY redeem_insert ON redemptions;
CREATE POLICY redeem_insert ON redemptions FOR INSERT WITH CHECK (
  staff_id = app_user_id() AND (app_is_super() OR (shop_id = app_shop_id() AND shop_is_writable(shop_id)))
  AND EXISTS (SELECT 1 FROM cards c WHERE c.id = card_id AND c.status = 'ACTIVE'));

-- 4) Equipo: el dueño solo puede activar/desactivar cajeros; crearlos y cambiar su clave va por funciones controladas
DROP POLICY members_write ON shop_members;
CREATE POLICY members_super ON shop_members FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
CREATE POLICY members_owner ON shop_members FOR UPDATE USING (shop_id = app_shop_id() AND app_is_owner() AND role = 'CASHIER')
  WITH CHECK (shop_id = app_shop_id() AND app_is_owner() AND role = 'CASHIER' AND shop_is_writable(shop_id));
REVOKE UPDATE ON shop_members FROM app_user;
GRANT UPDATE (active) ON shop_members TO app_user;
CREATE POLICY users_shop_read ON users FOR SELECT USING (
  EXISTS (SELECT 1 FROM shop_members m WHERE m.user_id = users.id AND m.shop_id = app_shop_id()));

CREATE FUNCTION owner_create_cashier(p_email text, p_name text, p_password_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v uuid;
BEGIN
  IF NOT app_is_owner() OR app_shop_id() IS NULL THEN RAISE EXCEPTION 'Solo el dueño puede crear cajeros' USING ERRCODE = '42501'; END IF;
  IF NOT shop_is_writable(app_shop_id()) THEN RAISE EXCEPTION 'El comercio no está activo' USING ERRCODE = '42501'; END IF;
  INSERT INTO users (email, name, password_hash, global_role) VALUES (lower(p_email), p_name, p_password_hash, 'STAFF') RETURNING id INTO v;
  INSERT INTO shop_members (shop_id, user_id, role) VALUES (app_shop_id(), v, 'CASHIER');
  RETURN v;
END $$;

CREATE FUNCTION owner_set_cashier_password(p_user uuid, p_password_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_owner() OR app_shop_id() IS NULL OR NOT shop_is_writable(app_shop_id()) THEN
    RAISE EXCEPTION 'Acción no permitida' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM shop_members WHERE shop_id = app_shop_id() AND user_id = p_user AND role = 'CASHIER') THEN
    RAISE EXCEPTION 'Cajero no encontrado' USING ERRCODE = '42501'; END IF;
  UPDATE users SET password_hash = p_password_hash WHERE id = p_user;
  UPDATE sessions SET revoked_at = now() WHERE subject_type = 'USER' AND subject_id = p_user AND revoked_at IS NULL;
END $$;
GRANT EXECUTE ON FUNCTION owner_create_cashier(text, text, text), owner_set_cashier_password(uuid, text) TO app_user;
