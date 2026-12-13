import type { Client } from './db';
import { EFFECTIVE_STATUS as EFF } from './admin-service';

export const PAGE_SIZE = 20;
const esc = (q: string) => q.replace(/[%_\\]/g, (m) => '\\' + m);

export async function shopHeader(c: Client) {
  return (await c.query(
    `SELECT s.id, s.name, ${EFF}::text AS status, s.access_until, shop_is_writable(s.id) AS writable, p.name AS plan_name, p.max_cashiers, p.max_customers
     FROM shops s LEFT JOIN plans p ON p.id = s.plan_id LIMIT 1`)).rows[0] as
    { id: string; name: string; status: string; access_until: Date | null; writable: boolean; plan_name: string | null; max_cashiers: number | null; max_customers: number | null } | undefined;
}

export async function dashboard(c: Client) {
  const [t, series, top, recent] = await Promise.all([
    c.query(`SELECT (SELECT count(*)::int FROM cards) AS cards,
                    (SELECT count(*)::int FROM cards WHERE status = 'ACTIVE') AS active_cards,
                    (SELECT count(*)::int FROM cards WHERE status = 'BLOCKED') AS blocked_cards,
                    (SELECT coalesce(sum(delta) FILTER (WHERE delta > 0),0)::int FROM stamp_ledger) AS stamps,
                    (SELECT coalesce(sum(delta) FILTER (WHERE delta > 0),0)::int FROM stamp_ledger WHERE created_at > now() - interval '7 days') AS stamps_7d,
                    (SELECT count(*)::int FROM cards WHERE created_at > now() - interval '7 days') AS new_7d,
                    (SELECT count(*)::int FROM redemptions) AS redeemed,
                    (SELECT count(*)::int FROM cards c JOIN rewards r ON r.program_id = c.program_id AND r.active AND r.stamps_required <= c.stamps_current
                       WHERE NOT EXISTS (SELECT 1 FROM redemptions d WHERE d.card_id = c.id AND d.reward_id = r.id AND d.cycle = c.cycle)) AS available_rewards`),
    c.query(`WITH days AS (SELECT d::date AS day FROM generate_series((now() AT TIME ZONE 'America/Asuncion')::date - 13, (now() AT TIME ZONE 'America/Asuncion')::date, interval '1 day') d)
             SELECT to_char(days.day, 'DD/MM') AS label,
                    (SELECT coalesce(sum(l.delta),0)::int FROM stamp_ledger l WHERE l.delta > 0 AND (l.created_at AT TIME ZONE 'America/Asuncion')::date = days.day) AS stamps
             FROM days ORDER BY days.day`),
    c.query(`SELECT cd.id, cu.name, cd.stamps_current, p.total_stamps FROM cards cd JOIN customers cu ON cu.id = cd.customer_id JOIN programs p ON p.id = cd.program_id
             WHERE cd.status = 'ACTIVE' ORDER BY cd.stamps_current DESC, cu.name LIMIT 5`),
    c.query(`SELECT * FROM (
               SELECT l.created_at, 'STAMP' AS type, cu.name AS customer, l.delta AS n, u.name AS staff, NULL::text AS detail FROM stamp_ledger l JOIN customers cu ON cu.id = l.customer_id LEFT JOIN users u ON u.id = l.staff_id
               UNION ALL SELECT r.created_at, 'REDEEM', cu.name, NULL, u.name, w.name FROM redemptions r JOIN customers cu ON cu.id = r.customer_id LEFT JOIN users u ON u.id = r.staff_id JOIN rewards w ON w.id = r.reward_id
               UNION ALL SELECT cd.created_at, 'JOIN', cu.name, NULL, NULL, NULL FROM cards cd JOIN customers cu ON cu.id = cd.customer_id
             ) x ORDER BY created_at DESC LIMIT 10`),
  ]);
  return { totals: t.rows[0], series: series.rows as { label: string; stamps: number }[], top: top.rows, recent: recent.rows };
}

export async function customersList(c: Client, f: { q?: string; page?: number }) {
  const page = Math.max(1, f.page ?? 1);
  const q = f.q?.trim();
  const digits = q?.replace(/\D/g, '') ?? '';
  const args = [q ? esc(q) : null, digits.length >= 3 ? esc(digits.replace(/^0/, '')) : null];
  const where = `($1::text IS NULL OR cu.name ILIKE '%' || $1 || '%' OR ($2::text IS NOT NULL AND cu.phone LIKE '%' || $2 || '%'))`;
  const [rows, total] = await Promise.all([
    c.query(`SELECT cd.id, cd.stamps_current, cd.status::text AS status, cd.created_at, cu.name, cu.phone, p.total_stamps,
               (SELECT max(l.created_at) FROM stamp_ledger l WHERE l.card_id = cd.id) AS last_stamp_at
             FROM cards cd JOIN customers cu ON cu.id = cd.customer_id JOIN programs p ON p.id = cd.program_id
             WHERE ${where} ORDER BY cd.created_at DESC LIMIT ${PAGE_SIZE} OFFSET $3`, [...args, (page - 1) * PAGE_SIZE]),
    c.query(`SELECT count(*)::int AS n FROM cards cd JOIN customers cu ON cu.id = cd.customer_id WHERE ${where}`, args),
  ]);
  return { rows: rows.rows, total: total.rows[0].n as number, page };
}

export async function customerDetail(c: Client, cardId: string) {
  const card = (await c.query(
    `SELECT cd.id, cd.stamps_current, cd.cycle, cd.status::text AS status, cd.created_at, cu.name, cu.phone, cu.blocked AS account_blocked,
            p.id AS program_id, p.display_name, p.total_stamps, p.primary_color, p.secondary_color, p.logo_url, p.card_image_url
     FROM cards cd JOIN customers cu ON cu.id = cd.customer_id JOIN programs p ON p.id = cd.program_id WHERE cd.id = $1`, [cardId])).rows[0];
  if (!card) return null;
  const [rewards, movements, redemptions] = await Promise.all([
    c.query(`SELECT r.id, r.name, r.stamps_required, r.active, (r.stamps_required <= $2) AS unlocked,
               EXISTS (SELECT 1 FROM redemptions d WHERE d.card_id = $1 AND d.reward_id = r.id AND d.cycle = $3) AS redeemed
             FROM rewards r WHERE r.program_id = $4 ORDER BY r.stamps_required`, [cardId, card.stamps_current, card.cycle, card.program_id]),
    c.query(`SELECT l.created_at, l.delta, l.method, u.name AS staff FROM stamp_ledger l LEFT JOIN users u ON u.id = l.staff_id WHERE l.card_id = $1 ORDER BY l.created_at DESC LIMIT 50`, [cardId]),
    c.query(`SELECT d.created_at, d.cycle, w.name AS reward, u.name AS staff FROM redemptions d JOIN rewards w ON w.id = d.reward_id LEFT JOIN users u ON u.id = d.staff_id WHERE d.card_id = $1 ORDER BY d.created_at DESC`, [cardId]),
  ]);
  return { card, rewards: rewards.rows, movements: movements.rows, redemptions: redemptions.rows };
}

export async function programWithRewards(c: Client) {
  const program = (await c.query(`SELECT id, name, display_name, primary_color, secondary_color, description, welcome_text, terms, total_stamps, reveal_rewards, logo_url, card_image_url, min_minutes_between_stamps, max_stamps_per_day
                                  FROM programs WHERE active ORDER BY created_at LIMIT 1`)).rows[0];
  if (!program) return null;
  const rewards = (await c.query(`SELECT id, name, description, redeem_conditions, stamps_required, image_url, active FROM rewards WHERE program_id = $1 ORDER BY stamps_required, name`, [program.id])).rows;
  return { program, rewards };
}

export async function team(c: Client) {
  return (await c.query(
    `SELECT u.id, u.name, u.email, m.active, m.created_at FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.role = 'CASHIER' ORDER BY m.created_at`)).rows as
    { id: string; name: string; email: string; active: boolean; created_at: Date }[];
}

export async function currentQr(c: Client) {
  return ((await c.query('SELECT code, version FROM shop_qr WHERE active ORDER BY created_at DESC LIMIT 1')).rows[0] as { code: string; version: number } | undefined) ?? null;
}
