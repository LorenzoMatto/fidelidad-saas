-- 0005_stamps: reglas de sellos y canjes aplicadas en la base (no dependen del código de la app).

ALTER TABLE programs
  ADD COLUMN min_minutes_between_stamps integer NOT NULL DEFAULT 5 CHECK (min_minutes_between_stamps BETWEEN 0 AND 1440),
  ADD COLUMN max_stamps_per_day integer NOT NULL DEFAULT 10 CHECK (max_stamps_per_day BETWEEN 1 AND 100);

ALTER TABLE stamp_ledger ADD COLUMN method text NOT NULL DEFAULT 'QR' CHECK (method IN ('QR','MANUAL','RESET'));
ALTER TABLE stamp_ledger DROP CONSTRAINT IF EXISTS stamp_ledger_delta_check;
ALTER TABLE stamp_ledger ADD CONSTRAINT stamp_ledger_delta_check CHECK (delta <> 0 AND delta BETWEEN -50 AND 50);

-- Un QR sirve una vez para sumar sellos y una vez para canjear
ALTER TABLE qr_token_uses ADD COLUMN kind text NOT NULL DEFAULT 'STAMP' CHECK (kind IN ('STAMP','REDEEM'));
ALTER TABLE qr_token_uses DROP CONSTRAINT qr_token_uses_pkey;
ALTER TABLE qr_token_uses ADD PRIMARY KEY (jti, kind);

-- La tarjeta no admite más sellos que los de su programa
CREATE FUNCTION stamp_cap_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur integer; tot integer;
BEGIN
  IF NEW.method = 'RESET' OR NEW.delta <= 0 THEN RETURN NEW; END IF;
  SELECT c.stamps_current, p.total_stamps INTO cur, tot FROM cards c JOIN programs p ON p.id = c.program_id WHERE c.id = NEW.card_id;
  IF cur + NEW.delta > tot THEN RAISE EXCEPTION 'La tarjeta no admite más sellos. Canjeá el premio para reiniciarla.' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_cap BEFORE INSERT ON stamp_ledger FOR EACH ROW EXECUTE FUNCTION stamp_cap_guard();

-- Un canje solo es válido si el premio es del programa, está activo, es del ciclo actual y alcanzan los sellos
CREATE FUNCTION redemption_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur integer; cyc integer; prog uuid; req integer; act boolean; rprog uuid;
BEGIN
  SELECT c.stamps_current, c.cycle, c.program_id INTO cur, cyc, prog FROM cards c WHERE c.id = NEW.card_id;
  SELECT r.stamps_required, r.active, r.program_id INTO req, act, rprog FROM rewards r WHERE r.id = NEW.reward_id;
  IF NEW.cycle <> cyc THEN RAISE EXCEPTION 'El canje no corresponde al ciclo actual de la tarjeta' USING ERRCODE = '23514'; END IF;
  IF rprog IS DISTINCT FROM prog OR NOT act THEN RAISE EXCEPTION 'Ese premio no está disponible' USING ERRCODE = '23514'; END IF;
  IF cur < req THEN RAISE EXCEPTION 'Sellos insuficientes para canjear este premio' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER redemption_check BEFORE INSERT ON redemptions FOR EACH ROW EXECUTE FUNCTION redemption_guard();

-- Al canjear el premio de mayor nivel, la tarjeta reinicia: se registra un movimiento de reinicio y empieza un ciclo nuevo
CREATE FUNCTION close_cycle() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur integer; prog uuid; top integer; req integer;
BEGIN
  SELECT c.stamps_current, c.program_id INTO cur, prog FROM cards c WHERE c.id = NEW.card_id;
  SELECT max(r.stamps_required) INTO top FROM rewards r WHERE r.program_id = prog AND r.active;
  SELECT r.stamps_required INTO req FROM rewards r WHERE r.id = NEW.reward_id;
  IF req >= top AND cur > 0 THEN
    INSERT INTO stamp_ledger (shop_id, card_id, customer_id, staff_id, delta, idempotency_key, method)
    VALUES (NEW.shop_id, NEW.card_id, NEW.customer_id, NEW.staff_id, -cur, 'reset:' || NEW.id, 'RESET');
    UPDATE cards SET cycle = cycle + 1 WHERE id = NEW.card_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER redemption_close_cycle AFTER INSERT ON redemptions FOR EACH ROW EXECUTE FUNCTION close_cycle();
