-- 0007_indexes: índices para consultas frecuentes (listados, perfil del cliente, auditoría).
CREATE INDEX cards_customer_idx ON cards (customer_id);
CREATE INDEX cards_shop_created_idx ON cards (shop_id, created_at DESC);
CREATE INDEX redemptions_shop_idx ON redemptions (shop_id, created_at DESC);
CREATE INDEX shop_members_user_idx ON shop_members (user_id) WHERE active;
CREATE INDEX audit_created_idx ON audit_logs (created_at DESC);
CREATE INDEX notifications_shop_idx ON notifications (shop_id, created_at DESC);
CREATE INDEX payments_shop_idx ON payments (shop_id, created_at DESC);
CREATE INDEX subscriptions_shop_idx ON subscriptions (shop_id, ends_at DESC);
CREATE INDEX shops_status_access_idx ON shops (status, access_until);
