import type { Client } from './db';

export type RewardRow = { id: string; name: string; description: string | null; redeem_conditions: string | null; image_url: string | null; stamps_required: number; active: boolean };
export type RewardView = {
  id: string; state: 'available' | 'redeemed' | 'locked' | 'hidden'; stampsRequired: number; remaining: number;
  name: string | null; description: string | null; conditions: string | null; imageUrl: string | null;
};

/**
 * Decide qué premios ve el cliente. Si el comercio los oculta, un premio bloqueado no revela su nombre ni detalles
 * (solo se muestra el siguiente objetivo como "premio sorpresa").
 */
export function shapeRewards(a: { rewards: RewardRow[]; stamps: number; redeemedIds: Set<string>; reveal: boolean }): RewardView[] {
  const out: RewardView[] = []; let hiddenShown = false;
  for (const r of [...a.rewards].sort((x, y) => x.stamps_required - y.stamps_required || x.name.localeCompare(y.name))) {
    const redeemed = a.redeemedIds.has(r.id);
    if (!r.active && !redeemed) continue;
    const base = { id: r.id, stampsRequired: r.stamps_required, remaining: Math.max(0, r.stamps_required - a.stamps) };
    const full = { name: r.name, description: r.description, conditions: r.redeem_conditions, imageUrl: r.image_url };
    if (redeemed) out.push({ ...base, ...full, state: 'redeemed' });
    else if (a.stamps >= r.stamps_required) out.push({ ...base, ...full, state: 'available' });
    else if (a.reveal) out.push({ ...base, ...full, state: 'locked' });
    else if (!hiddenShown) { hiddenShown = true; out.push({ ...base, name: null, description: null, conditions: null, imageUrl: null, state: 'hidden' }); }
  }
  return out;
}

export type CardOverview = {
  id: string; stamps_current: number; status: string; shop_name: string; shop_writable: boolean; display_name: string; program_name: string;
  primary_color: string; secondary_color: string; logo_url: string | null; card_image_url: string | null; total_stamps: number;
  available_rewards: number; next_goal: number | null;
};
export const myCards = (c: Client) => c.query<CardOverview>(
  `SELECT cd.id, cd.stamps_current, cd.status::text AS status, s.name AS shop_name, shop_is_writable(s.id) AS shop_writable,
          p.display_name, p.name AS program_name, p.primary_color, p.secondary_color, p.logo_url, p.card_image_url, p.total_stamps,
          (SELECT count(*)::int FROM rewards r WHERE r.program_id = cd.program_id AND r.active AND r.stamps_required <= cd.stamps_current
             AND NOT EXISTS (SELECT 1 FROM redemptions d WHERE d.card_id = cd.id AND d.reward_id = r.id AND d.cycle = cd.cycle)) AS available_rewards,
          (SELECT min(r.stamps_required)::int FROM rewards r WHERE r.program_id = cd.program_id AND r.active AND r.stamps_required > cd.stamps_current) AS next_goal
   FROM cards cd JOIN shops s ON s.id = cd.shop_id JOIN programs p ON p.id = cd.program_id ORDER BY cd.created_at`).then((r) => r.rows);

export type CardViewData = {
  id: string; status: string; stamps: number; total: number; nextGoal: number | null; publicCode: string; redeemedCount: number;
  shop: { name: string; writable: boolean };
  program: { displayName: string; name: string; description: string | null; welcomeText: string | null; terms: string | null; primary: string; secondary: string; logoUrl: string | null; imageUrl: string | null };
  rewards: RewardView[];
  movements: { at: string; delta: number; reset: boolean }[];
  redemptions: { at: string; reward: string }[];
};

export async function cardView(c: Client, cardId: string): Promise<CardViewData | null> {
  const card = (await c.query(
    `SELECT cd.id, cd.public_code, cd.stamps_current, cd.cycle, cd.status::text AS status, s.name AS shop_name, shop_is_writable(s.id) AS writable,
            p.id AS program_id, p.display_name, p.name AS program_name, p.description, p.welcome_text, p.terms, p.total_stamps, p.reveal_rewards,
            p.primary_color, p.secondary_color, p.logo_url, p.card_image_url
     FROM cards cd JOIN shops s ON s.id = cd.shop_id JOIN programs p ON p.id = cd.program_id WHERE cd.id = $1`, [cardId])).rows[0];
  if (!card) return null;
  const [rewards, redeemed, movements, history] = await Promise.all([
    c.query<RewardRow>('SELECT id, name, description, redeem_conditions, image_url, stamps_required, active FROM rewards WHERE program_id = $1', [card.program_id]),
    c.query<{ reward_id: string }>('SELECT reward_id FROM redemptions WHERE card_id = $1 AND cycle = $2', [cardId, card.cycle]),
    c.query<{ created_at: Date; delta: number; method: string }>('SELECT created_at, delta, method FROM stamp_ledger WHERE card_id = $1 ORDER BY created_at DESC LIMIT 30', [cardId]),
    c.query<{ created_at: Date; name: string }>('SELECT d.created_at, w.name FROM redemptions d JOIN rewards w ON w.id = d.reward_id WHERE d.card_id = $1 ORDER BY d.created_at DESC LIMIT 20', [cardId]),
  ]);
  const shaped = shapeRewards({ rewards: rewards.rows, stamps: card.stamps_current, redeemedIds: new Set(redeemed.rows.map((r) => r.reward_id)), reveal: card.reveal_rewards });
  const next = shaped.filter((r) => r.state === 'locked' || r.state === 'hidden').map((r) => r.stampsRequired)[0] ?? null;
  return {
    id: card.id, status: card.status, stamps: card.stamps_current, total: card.total_stamps, nextGoal: next, publicCode: card.public_code, redeemedCount: redeemed.rows.length,
    shop: { name: card.shop_name, writable: card.writable },
    program: { displayName: card.display_name, name: card.program_name, description: card.description, welcomeText: card.welcome_text, terms: card.terms,
      primary: card.primary_color, secondary: card.secondary_color, logoUrl: card.logo_url, imageUrl: card.card_image_url },
    rewards: shaped,
    movements: movements.rows.map((m) => ({ at: new Date(m.created_at).toISOString(), delta: m.delta, reset: m.method === 'RESET' })),
    redemptions: history.rows.map((h) => ({ at: new Date(h.created_at).toISOString(), reward: h.name })),
  };
}

export const myProfile = (c: Client) => c.query<{ id: string; name: string; phone: string }>('SELECT id, name, phone FROM customers').then((r) => r.rows[0]);
