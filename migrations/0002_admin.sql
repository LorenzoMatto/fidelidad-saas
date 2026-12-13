-- 0002_admin: permisos del Super Admin (planes, usuarios de comercio) sin abrir la puerta a otros roles.

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY plans_read ON plans FOR SELECT USING (true);
CREATE POLICY plans_super ON plans FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());
GRANT INSERT, UPDATE ON plans TO app_user;
GRANT UPDATE (name, active) ON users TO app_user; -- la política users_super restringe esto al Super Admin

CREATE FUNCTION admin_create_user(p_email text, p_name text, p_password_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v uuid;
BEGIN
  IF NOT app_is_super() THEN RAISE EXCEPTION 'Solo el Super Admin puede crear usuarios' USING ERRCODE = '42501'; END IF;
  INSERT INTO users (email, name, password_hash, global_role) VALUES (lower(p_email), p_name, p_password_hash, 'STAFF') RETURNING id INTO v;
  RETURN v;
END $$;

-- Cambia la contraseña y cierra todas las sesiones abiertas de ese usuario.
CREATE FUNCTION admin_set_password(p_user uuid, p_password_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_super() THEN RAISE EXCEPTION 'Solo el Super Admin puede cambiar contraseñas' USING ERRCODE = '42501'; END IF;
  UPDATE users SET password_hash = p_password_hash WHERE id = p_user AND global_role = 'STAFF';
  UPDATE sessions SET revoked_at = now() WHERE subject_type = 'USER' AND subject_id = p_user AND revoked_at IS NULL;
END $$;

GRANT EXECUTE ON FUNCTION admin_create_user(text, text, text), admin_set_password(uuid, text) TO app_user;
