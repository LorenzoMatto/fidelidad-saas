import type { Client } from './db';
import { EFFECTIVE_STATUS as EFF } from './admin-service';

export const PAGE_SIZE = 20;
const esc = (q: string) => q.replace(/[%_\\]/g, (m) => '\\' + m);

export async function dashboard(c: Client) {
  const [totals, byStatus, series, top, recent] = await Promise.all([
    c.query(`SELECT (SELECT count(*)::int FROM shops) AS shops, (SELECT count(*)::int FROM customers) AS customers,
                    (SELECT count(*)::int FROM cards) AS cards,
                    (SELECT coalesce(sum(delta) FILTER (WHERE delta > 0),0)::int FROM stamp_ledger) AS stamps,
                    (SELECT count(*)::int FROM redemptions) AS redemptions,
                    (SELECT count(*)::int FROM stamp_ledger WHERE created_at > now() - interval '7 days') AS movements_7d`),
    c.query(`SELECT ${EFF}::text AS status, count(*)::int AS n FROM shops s GROUP BY 1`),
    c.query(`WITH days AS (SELECT d::date AS day FROM generate_series((now() AT TIME ZONE 'America/Asuncion')::date - 13, (now() AT TIME ZONE 'America/Asuncion')::date, interval '1 day') d)
             SELECT to_char(days.day, 'DD/MM') AS label,
                    (SELECT coalesce(sum(l.delta),0)::int FROM stamp_ledger l WHERE l.delta > 0 AND (l.created_at AT TIME ZONE 'America/Asuncion')::date = days.day) AS stamps
             FROM days ORDER BY days.day`),
    c.query(`SELECT s.id, s.name,
               (SELECT coalesce(sum(delta),0)::int FROM stamp_ledger l WHERE l.shop_id = s.id AND l.delta > 0 AND l.created_at > now() - interval '30 days') AS stamps,
               (SELECT count(*)::int FROM cards c WHERE c.shop_id = s.id) AS cards
             FROM shops s ORDER BY stamps DESC, cards DESC, s.name LIMIT 5`),
    c.query(`SELECT s.id, s.name, s.access_until, ${EFF}::text AS status FROM shops s
             WHERE s.status IN ('TRIAL','ACTIVE') AND s.access_until IS NOT NULL AND s.access_until < now() + interval '7 days' ORDER BY s.access_until LIMIT 6`),
  ]);
  const counts: Record<string, number> = { TRIAL: 0, ACTIVE: 0, PENDING_PAYMENT: 0, SUSPENDED: 0, EXPIRED: 0 };
  for (const r of byStatus.rows) counts[r.status] = r.n;
  return { totals: totals.rows[0], counts, series: series.rows as { label: string; stamps: number }[], top: top.rows, expiring: recent.rows };
}

export async function listShops(c: Client, f: { q?: string; status?: string; page?: number }) {
  const page = Math.max(1, f.page ?? 1);
  const where = `($1::text IS NULL OR s.name ILIKE '%' || $1 || '%' OR s.slug ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR ${EFF}::text = $2)`;
  const args = [f.q ? esc(f.q) : null, f.status || null];
  const [rows, total] = await Promise.all([
    c.query(`SELECT s.id, s.name, s.slug, ${EFF}::text AS status, s.access_until, p.name AS plan_name,
               (SELECT count(*)::int FROM cards c WHERE c.shop_id = s.id) AS cards,
               (SELECT coalesce(sum(delta) FILTER (WHERE delta > 0),0)::int FROM stamp_ledger l WHERE l.shop_id = s.id) AS stamps
             FROM shops s LEFT JOIN plans p ON p.id = s.plan_id WHERE ${where} ORDER BY s.created_at DESC LIMIT ${PAGE_SIZE} OFFSET $3`, [...args, (page - 1) * PAGE_SIZE]),
    c.query(`SELECT count(*)::int AS n FROM shops s WHERE ${where}`, args),
  ]);
  return { rows: rows.rows, total: total.rows[0].n as number, page };
}

export async function shopDetail(c: Client, id: string) {
  const shop = (await c.query(`SELECT s.id, s.name, s.slug, s.plan_id, s.access_until, s.created_at, s.status::text AS raw_status, ${EFF}::text AS status, p.name AS plan_name
                               FROM shops s LEFT JOIN plans p ON p.id = s.plan_id WHERE s.id = $1`, [id])).rows[0];
  if (!shop) return null;
  const [members, programs, rewards, subs, pays, activity, stats, qr, usage] = await Promise.all([
    c.query(`SELECT u.id, u.email, u.name, u.active AS user_active, m.role, m.active FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.shop_id = $1 ORDER BY m.role, u.name`, [id]),
    c.query('SELECT id, name, total_stamps, reveal_rewards, active FROM programs WHERE shop_id = $1 ORDER BY created_at', [id]),
    c.query('SELECT id, program_id, name, stamps_required, active FROM rewards WHERE shop_id = $1 ORDER BY stamps_required', [id]),
    c.query(`SELECT kind::text, starts_at, ends_at FROM subscriptions WHERE shop_id = $1 ORDER BY ends_at DESC LIMIT 15`, [id]),
    c.query('SELECT amount_pyg, method, period_start, period_end, created_at FROM payments WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 20', [id]),
    c.query(`SELECT a.action, a.created_at, a.actor_type, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
             WHERE a.shop_id = $1 ORDER BY a.created_at DESC LIMIT 25`, [id]),
    c.query(`SELECT (SELECT count(*)::int FROM cards WHERE shop_id = $1) AS cards,
                    (SELECT coalesce(sum(delta) FILTER (WHERE delta > 0),0)::int FROM stamp_ledger WHERE shop_id = $1) AS stamps,
                    (SELECT count(*)::int FROM redemptions WHERE shop_id = $1) AS redemptions,
                    (SELECT max(created_at) FROM stamp_ledger WHERE shop_id = $1) AS last_stamp_at`, [id]),
    c.query('SELECT code FROM shop_qr WHERE shop_id = $1 AND active ORDER BY created_at DESC LIMIT 1', [id]),
    c.query(`SELECT (SELECT count(*)::int FROM cards WHERE shop_id = $1) AS clients, (SELECT count(*)::int FROM shop_members WHERE shop_id = $1 AND role = 'CASHIER' AND active) AS cashiers,
                    (SELECT count(*)::int FROM programs WHERE shop_id = $1 AND active) AS programs, p.max_customers, p.max_cashiers, p.max_programs, coalesce(p.grace_days, 7) AS grace_days
             FROM shops s LEFT JOIN plans p ON p.id = s.plan_id WHERE s.id = $1`, [id]),
  ]);
  return { shop, members: members.rows, programs: programs.rows, rewards: rewards.rows, subscriptions: subs.rows, payments: pays.rows,
           activity: activity.rows, stats: stats.rows[0], qrCode: (qr.rows[0]?.code as string | undefined) ?? null, usage: usage.rows[0] };
}

export const listPlans = (c: Client) => c.query(
  `SELECT p.*, (SELECT count(*)::int FROM shops s WHERE s.plan_id = p.id) AS shops FROM plans p ORDER BY p.price_pyg, p.name`).then((r) => r.rows);

export async function listAudit(c: Client, f: { shopId?: string; action?: string; page?: number }) {
  const page = Math.max(1, f.page ?? 1);
  const where = `($1::uuid IS NULL OR a.shop_id = $1) AND ($2::text IS NULL OR a.action = $2)`;
  const args = [f.shopId || null, f.action || null];
  const [rows, total] = await Promise.all([
    c.query(`SELECT a.id, a.action, a.created_at, a.actor_type, a.ip, a.before, a.after, s.name AS shop_name, u.name AS actor_name
             FROM audit_logs a LEFT JOIN shops s ON s.id = a.shop_id LEFT JOIN users u ON u.id = a.actor_id
             WHERE ${where} ORDER BY a.created_at DESC LIMIT ${PAGE_SIZE} OFFSET $3`, [...args, (page - 1) * PAGE_SIZE]),
    c.query(`SELECT count(*)::int AS n FROM audit_logs a WHERE ${where}`, args),
  ]);
  return { rows: rows.rows, total: total.rows[0].n as number, page };
}
