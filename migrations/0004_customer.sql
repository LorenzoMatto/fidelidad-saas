-- 0004_customer: cambio de PIN del cliente (cierra las demás sesiones, mantiene la actual).
CREATE FUNCTION customer_set_pin(p_hash text, p_keep_sid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_customer_id() IS NULL THEN RAISE EXCEPTION 'Acción no permitida' USING ERRCODE = '42501'; END IF;
  UPDATE customers SET pin_hash = p_hash WHERE id = app_customer_id();
  UPDATE sessions SET revoked_at = now()
   WHERE subject_type = 'CUSTOMER' AND subject_id = app_customer_id() AND revoked_at IS NULL AND id <> p_keep_sid;
END $$;
GRANT EXECUTE ON FUNCTION customer_set_pin(text, uuid) TO app_user;
