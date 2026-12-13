-- 0006_subscriptions: vencimiento automático, período de gracia, avisos y limpieza.

ALTER TABLE plans ADD COLUMN grace_days integer NOT NULL DEFAULT 7 CHECK (grace_days BETWEEN 0 AND 90);
ALTER TABLE notifications ADD COLUMN ref text;
CREATE UNIQUE INDEX notifications_dedupe ON notifications (shop_id, type, ref) WHERE shop_id IS NOT NULL AND ref IS NOT NULL;

-- Solo la tarea programada (SYSTEM) o el Super Admin pueden ejecutarla.
CREATE FUNCTION run_subscription_sweep() RETURNS TABLE (expired integer, lapsed integer, warned integer, cleaned integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n_exp integer := 0; n_lap integer := 0; n_warn integer := 0; n_clean integer := 0;
BEGIN
  IF coalesce(current_setting('app.role', true), '') NOT IN ('SYSTEM', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  -- 1) Prueba o suscripción vencida -> pendiente de pago (se bloquea la entrega de sellos; la información se conserva)
  FOR r IN SELECT id, status::text AS status FROM shops WHERE status IN ('TRIAL','ACTIVE') AND access_until IS NOT NULL AND access_until <= now() FOR UPDATE LOOP
    UPDATE shops SET status = 'PENDING_PAYMENT' WHERE id = r.id;
    INSERT INTO audit_logs (shop_id, actor_type, action, entity, entity_id, before, after)
      VALUES (r.id, 'SYSTEM', 'SHOP_STATUS_CHANGED', 'shop', r.id, jsonb_build_object('status', r.status), jsonb_build_object('status', 'PENDING_PAYMENT', 'reason', 'Vencimiento automático'));
    INSERT INTO notifications (shop_id, type, body, ref)
      VALUES (r.id, 'ACCESS_EXPIRED', 'Tu acceso venció. Para seguir entregando sellos, regularizá tu suscripción con el administrador. Tus datos y los de tus clientes se conservan.', to_char(now(), 'YYYY-MM-DD'))
      ON CONFLICT DO NOTHING;
    n_exp := n_exp + 1;
  END LOOP;

  -- 2) Se agotó el período de gracia -> vencido
  FOR r IN SELECT s.id FROM shops s LEFT JOIN plans p ON p.id = s.plan_id
           WHERE s.status = 'PENDING_PAYMENT' AND s.access_until IS NOT NULL AND s.access_until + make_interval(days => coalesce(p.grace_days, 7)) <= now() FOR UPDATE OF s LOOP
    UPDATE shops SET status = 'EXPIRED' WHERE id = r.id;
    INSERT INTO audit_logs (shop_id, actor_type, action, entity, entity_id, before, after)
      VALUES (r.id, 'SYSTEM', 'SHOP_STATUS_CHANGED', 'shop', r.id, jsonb_build_object('status', 'PENDING_PAYMENT'), jsonb_build_object('status', 'EXPIRED', 'reason', 'Período de gracia agotado'));
    n_lap := n_lap + 1;
  END LOOP;

  -- 3) Aviso a los comercios que vencen en 3 días o menos (una vez por fecha de vencimiento)
  INSERT INTO notifications (shop_id, type, body, ref)
    SELECT s.id, 'EXPIRING_SOON', 'Tu acceso vence el ' || to_char(s.access_until AT TIME ZONE 'America/Asuncion', 'DD/MM/YYYY') || '. Contactá al administrador para renovarlo y no interrumpir la entrega de sellos.', s.access_until::date::text
    FROM shops s WHERE s.status IN ('TRIAL','ACTIVE') AND s.access_until > now() AND s.access_until <= now() + interval '3 days'
    ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n_warn = ROW_COUNT;

  -- 4) Limpieza de datos técnicos vencidos (nunca toca sellos, canjes ni auditoría)
  DELETE FROM auth_attempts WHERE created_at < now() - interval '2 days';
  GET DIAGNOSTICS n_clean = ROW_COUNT;
  DELETE FROM sessions WHERE expires_at < now() - interval '30 days' OR revoked_at < now() - interval '30 days';

  RETURN QUERY SELECT n_exp, n_lap, n_warn, n_clean;
END $$;
GRANT EXECUTE ON FUNCTION run_subscription_sweep() TO app_user;
