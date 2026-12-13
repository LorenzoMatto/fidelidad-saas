import type { Client } from './db';

export async function shopSummary(c: Client) {
  const [shop, customers, stamps, recent] = await Promise.all([
    c.query('SELECT name, status, access_until FROM shops LIMIT 1'),
    c.query('SELECT count(*)::int AS n FROM cards'),
    c.query('SELECT coalesce(sum(delta),0)::int AS n FROM stamp_ledger'),
    c.query('SELECT action, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 5'),
  ]);
  return { shop: shop.rows[0], customers: customers.rows[0].n, stamps: stamps.rows[0].n, recent: recent.rows };
}
