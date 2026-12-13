import { z } from 'zod';
import type { Client } from './db';
import { HttpError } from './errors';
import { audit } from './audit';
import { verifyQrToken, type QrClaims } from './qr-token';
import { normalizePhone } from './validation';

export type Actor = { userId: string; shopId: string };

export const identifySchema = z.union([
  z.object({ token: z.string().min(20).max(1000) }),
  z.object({ query: z.string().trim().min(3).max(60) }),
]);
export const stampSchema = z.object({
  cardId: z.string().uuid(), delta: z.union([z.literal(1), z.literal(2)]),
  idempotencyKey: z.string().min(8).max(100), token: z.string().min(20).max(1000).optional(),
});
export const redeemSchema = z.object({ cardId: z.string().uuid(), rewardId: z.string().uuid(), token: z.string().min(20).max(1000).optional() });

export type PosReward = { id: string; name: string; stampsRequired: number; state: 'available' | 'redeemed' | 'locked' };
export type PosCard = {
  cardId: string; customerName: string; phoneHint: string; status: string; stamps: number; total: number; remaining: number;
  displayName: string; primary: string; secondary: string; logoUrl: string | null; rewards: PosReward[];
  waitSeconds: number; dailyRemaining: number; canStamp: boolean; blockReason: string | null;
};

const lock = (c: Client, cardId: string) => c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [cardId]); // serializa operaciones de una misma tarjeta

async function shopWritable(c: Client, shopId: string) {
  return (await c.query<{ w: boolean }>('SELECT shop_is_writable($1) AS w', [shopId])).rows[0]?.w === true;
}

export async function posCard(c: Client, cardId: string): Promise<PosCard | null> {
  const card = (await c.query(
    `SELECT cd.id, cd.shop_id, cd.stamps_current, cd.cycle, cd.status::text AS status, cd.program_id, cu.name, cu.phone,
            p.display_name, p.total_stamps, p.primary_color, p.secondary_color, p.logo_url, p.min_minutes_between_stamps, p.max_stamps_per_day
     FROM cards cd JOIN customers cu ON cu.id = cd.customer_id JOIN programs p ON p.id = cd.program_id WHERE cd.id = $1`, [cardId])).rows[0];
  if (!card) return null;
  const [rewards, redeemed, lim, writable] = await Promise.all([
    c.query<{ id: string; name: string; stamps_required: number }>('SELECT id, name, stamps_required FROM rewards WHERE program_id = $1 AND active ORDER BY stamps_required', [card.program_id]),
    c.query<{ reward_id: string }>('SELECT reward_id FROM redemptions WHERE card_id = $1 AND cycle = $2', [cardId, card.cycle]),
    c.query<{ day: number; since: number | null }>(
      `SELECT coalesce(sum(delta) FILTER (WHERE delta > 0 AND created_at > now() - interval '24 hours'),0)::int AS day,
              extract(epoch FROM now() - max(created_at) FILTER (WHERE delta > 0))::float AS since
       FROM stamp_ledger WHERE card_id = $1`, [cardId]),
    shopWritable(c, card.shop_id),
  ]);
  const done = new Set(redeemed.rows.map((r) => r.reward_id));
  const wait = lim.rows[0].since == null ? 0 : Math.max(0, Math.ceil(card.min_minutes_between_stamps * 60 - lim.rows[0].since));
  const dailyRemaining = Math.max(0, card.max_stamps_per_day - lim.rows[0].day);
  const remaining = Math.max(0, card.total_stamps - card.stamps_current);
  const blockReason = card.status === 'BLOCKED' ? 'Cliente bloqueado' : !writable ? 'El comercio no está activo' : remaining === 0 ? 'Tarjeta completa: canjeá el premio para reiniciarla'
    : wait > 0 ? `Recibió un sello hace poco. Podrá recibir otro en ${Math.ceil(wait / 60)} min` : dailyRemaining === 0 ? 'Llegó al máximo de sellos por día' : null;
  const phone = card.phone as string;
  return {
    cardId: card.id, customerName: card.name, phoneHint: `0${phone.slice(3, 4)}** ***${phone.slice(-3)}`, status: card.status,
    stamps: card.stamps_current, total: card.total_stamps, remaining, displayName: card.display_name, primary: card.primary_color, secondary: card.secondary_color, logoUrl: card.logo_url,
    rewards: rewards.rows.map((r) => ({ id: r.id, name: r.name, stampsRequired: r.stamps_required, state: done.has(r.id) ? 'redeemed' : card.stamps_current >= r.stamps_required ? 'available' : 'locked' })),
    waitSeconds: wait, dailyRemaining, canStamp: blockReason === null, blockReason,
  };
}

async function claimsFor(a: Actor, token: string): Promise<QrClaims> {
  const t = await verifyQrToken(token);
  if (t.shopId !== a.shopId) throw new HttpError(403, 'QR_OTRO_COMERCIO', 'Esta tarjeta pertenece a otro comercio');
  return t;
}
async function consumeToken(c: Client, a: Actor, token: string, cardId: string, kind: 'STAMP' | 'REDEEM') {
  const t = await claimsFor(a, token);
  if (t.cardId !== cardId) throw new HttpError(400, 'QR_NO_COINCIDE', 'El QR no corresponde a esa tarjeta');
  try { await c.query('INSERT INTO qr_token_uses (jti, shop_id, card_id, kind) VALUES ($1,$2,$3,$4)', [t.jti, a.shopId, cardId, kind]); }
  catch (e: any) { if (e?.code === '23505') throw new HttpError(409, 'QR_USADO', 'Este QR ya se usó para esta operación. Pedile al cliente que espere el QR nuevo.'); throw e; }
}

export async function identify(c: Client, a: Actor, input: z.output<typeof identifySchema>) {
  if ('token' in input) {
    const t = await claimsFor(a, input.token);
    const card = await posCard(c, t.cardId); // RLS: solo tarjetas del propio comercio
    if (!card) throw new HttpError(404, 'CLIENTE_NO_ENCONTRADO', 'No encontramos esa tarjeta en tu comercio');
    const used = (await c.query<{ kind: string }>('SELECT kind FROM qr_token_uses WHERE jti = $1', [t.jti])).rows.map((r) => r.kind);
    return { card, method: 'QR' as const, tokenUsed: { STAMP: used.includes('STAMP'), REDEEM: used.includes('REDEEM') } };
  }
  const phone = normalizePhone(input.query);
  const row = (await c.query<{ id: string }>(
    `SELECT cd.id FROM cards cd JOIN customers cu ON cu.id = cd.customer_id WHERE cd.public_code = $1 OR ($2::text IS NOT NULL AND cu.phone = $2) LIMIT 1`, [input.query, phone])).rows[0];
  if (!row) throw new HttpError(404, 'CLIENTE_NO_ENCONTRADO', 'No encontramos un cliente con ese teléfono o código en tu comercio');
  return { card: (await posCard(c, row.id))!, method: 'MANUAL' as const, tokenUsed: { STAMP: false, REDEEM: false } };
}

export async function addStamps(c: Client, a: Actor, input: z.output<typeof stampSchema>, ip?: string) {
  if (input.token) await claimsFor(a, input.token); // falla rápido: vencido, manipulado o de otro comercio
  await lock(c, input.cardId);
  const prev = (await c.query<{ card_id: string; delta: number }>('SELECT card_id, delta FROM stamp_ledger WHERE shop_id = $1 AND idempotency_key = $2', [a.shopId, input.idempotencyKey])).rows[0];
  if (prev) { // reintento o doble clic: se devuelve el resultado original sin sumar de nuevo
    if (prev.card_id !== input.cardId || prev.delta !== input.delta) throw new HttpError(409, 'CLAVE_REUTILIZADA', 'La operación ya se registró con otros datos');
    return { card: (await posCard(c, input.cardId))!, duplicate: true };
  }
  const before = await posCard(c, input.cardId);
  if (!before) throw new HttpError(404, 'CLIENTE_NO_ENCONTRADO', 'No encontramos esa tarjeta en tu comercio');
  if (before.status === 'BLOCKED') throw new HttpError(403, 'TARJETA_BLOQUEADA', 'Este cliente está bloqueado');
  if (before.blockReason === 'El comercio no está activo') throw new HttpError(403, 'COMERCIO_INACTIVO', 'Tu comercio no puede entregar sellos en este momento');
  if (before.remaining === 0) throw new HttpError(409, 'TARJETA_COMPLETA', 'La tarjeta está completa. Canjeá el premio para reiniciarla.');
  if (input.delta > before.remaining) throw new HttpError(409, 'EXCEDE_TARJETA', `Solo faltan ${before.remaining} sello${before.remaining === 1 ? '' : 's'} para completar la tarjeta`);
  if (before.waitSeconds > 0) throw new HttpError(429, 'DEMASIADO_PRONTO', `Este cliente recibió un sello hace poco. Podrá recibir otro en ${Math.ceil(before.waitSeconds / 60)} min.`);
  if (before.dailyRemaining < input.delta) throw new HttpError(429, 'LIMITE_DIARIO', 'Este cliente alcanzó el máximo de sellos por día');
  if (input.token) await consumeToken(c, a, input.token, input.cardId, 'STAMP');
  await c.query(`INSERT INTO stamp_ledger (shop_id, card_id, customer_id, staff_id, delta, idempotency_key, method)
                 SELECT shop_id, id, customer_id, $2, $3, $4, $5 FROM cards WHERE id = $1`, [input.cardId, a.userId, input.delta, input.idempotencyKey, input.token ? 'QR' : 'MANUAL']);
  const after = (await posCard(c, input.cardId))!;
  await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'STAMP_ADDED', entity: 'card', entityId: input.cardId,
    before: { stamps: before.stamps }, after: { stamps: after.stamps, delta: input.delta, method: input.token ? 'QR' : 'MANUAL' }, ip });
  return { card: after, duplicate: false };
}

export async function redeemReward(c: Client, a: Actor, input: z.output<typeof redeemSchema>, ip?: string) {
  if (input.token) await claimsFor(a, input.token);
  await lock(c, input.cardId);
  const before = await posCard(c, input.cardId);
  if (!before) throw new HttpError(404, 'CLIENTE_NO_ENCONTRADO', 'No encontramos esa tarjeta en tu comercio');
  if (before.status === 'BLOCKED') throw new HttpError(403, 'TARJETA_BLOQUEADA', 'Este cliente está bloqueado');
  if (before.blockReason === 'El comercio no está activo') throw new HttpError(403, 'COMERCIO_INACTIVO', 'Tu comercio no puede canjear premios en este momento');
  const reward = before.rewards.find((r) => r.id === input.rewardId);
  if (!reward) throw new HttpError(404, 'PREMIO_NO_DISPONIBLE', 'Ese premio no está disponible');
  if (reward.state === 'redeemed') {
    const recent = (await c.query('SELECT 1 FROM redemptions WHERE card_id = $1 AND reward_id = $2 AND staff_id = $3 AND created_at > now() - interval \'30 seconds\'', [input.cardId, input.rewardId, a.userId])).rows[0];
    if (recent) return { card: before, duplicate: true }; // doble clic
    throw new HttpError(409, 'YA_CANJEADO', 'Ese premio ya fue canjeado en este ciclo');
  }
  if (reward.state !== 'available') throw new HttpError(409, 'SELLOS_INSUFICIENTES', `Faltan ${reward.stampsRequired - before.stamps} sellos para este premio`);
  if (input.token) await consumeToken(c, a, input.token, input.cardId, 'REDEEM');
  await c.query(`INSERT INTO redemptions (shop_id, card_id, customer_id, reward_id, staff_id, cycle)
                 SELECT shop_id, id, customer_id, $2, $3, cycle FROM cards WHERE id = $1`, [input.cardId, input.rewardId, a.userId]);
  const after = (await posCard(c, input.cardId))!;
  await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'REWARD_REDEEMED', entity: 'card', entityId: input.cardId,
    before: { stamps: before.stamps }, after: { reward: reward.name, stamps: after.stamps, method: input.token ? 'QR' : 'MANUAL', reset: after.stamps === 0 && before.stamps > 0 }, ip });
  return { card: after, duplicate: false, reset: after.stamps === 0 && before.stamps > 0 };
}

export async function recentActivity(c: Client, limit = 5) {
  return (await c.query(
    `SELECT * FROM (
       SELECT l.created_at, 'STAMP' AS type, cu.name AS customer, l.delta AS n, u.name AS staff, l.method AS detail FROM stamp_ledger l
         JOIN customers cu ON cu.id = l.customer_id LEFT JOIN users u ON u.id = l.staff_id WHERE l.method <> 'RESET'
       UNION ALL SELECT r.created_at, 'REDEEM', cu.name, NULL, u.name, w.name FROM redemptions r
         JOIN customers cu ON cu.id = r.customer_id LEFT JOIN users u ON u.id = r.staff_id JOIN rewards w ON w.id = r.reward_id
     ) x ORDER BY created_at DESC LIMIT $1`, [limit])).rows as { created_at: string; type: 'STAMP' | 'REDEEM'; customer: string; n: number | null; staff: string | null; detail: string }[];
}
