import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Client } from './db';
import { HttpError, forbidden } from './errors';
import { audit } from './audit';
import { hashSecret } from './password';

export type Actor = { userId: string; shopId: string };

const nullable = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' || v === undefined ? null : v), s.nullable());
const blank = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), s.optional());
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido');
const assetUrl = z.string().regex(/^\/api\/assets\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, 'Imagen inválida');
const genPassword = () => randomBytes(9).toString('base64url');

export const programSchema = z.object({
  name: z.string().trim().min(2).max(80),
  displayName: z.string().trim().min(2).max(80),
  primaryColor: hex, secondaryColor: hex,
  description: nullable(z.string().trim().max(500)),
  welcomeText: nullable(z.string().trim().max(300)),
  terms: nullable(z.string().trim().max(2000)),
  totalStamps: z.coerce.number().int().min(1).max(50),
  revealRewards: z.boolean(),
  minMinutesBetweenStamps: z.coerce.number().int().min(0).max(1440).default(5),
  maxStampsPerDay: z.coerce.number().int().min(1).max(100).default(10),
  logoUrl: nullable(assetUrl), cardImageUrl: nullable(assetUrl),
});
export const rewardSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: nullable(z.string().trim().max(300)),
  redeemConditions: nullable(z.string().trim().max(300)),
  stampsRequired: z.coerce.number().int().min(1).max(50),
  imageUrl: nullable(assetUrl),
  active: z.boolean().default(true),
});
export const cashierSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  password: blank(z.string().min(8).max(100)),
});
export const cashierOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('activate') }),
  z.object({ op: z.literal('deactivate') }),
  z.object({ op: z.literal('reset_password'), password: blank(z.string().min(8).max(100)) }),
]);
export const cardOpSchema = z.object({ op: z.enum(['block', 'unblock']) });

async function activeProgram(c: Client, shopId: string) {
  const p = (await c.query<{ id: string; total_stamps: number }>('SELECT id, total_stamps FROM programs WHERE shop_id = $1 AND active ORDER BY created_at LIMIT 1', [shopId])).rows[0];
  if (!p) throw new HttpError(404, 'PROGRAMA_NO_ENCONTRADO', 'El comercio no tiene un programa activo');
  return p;
}
async function assertOwnAssets(c: Client, urls: (string | null)[]) {
  for (const u of urls) {
    if (!u) continue;
    const ok = (await c.query('SELECT 1 FROM assets WHERE id = $1', [u.split('/').pop()])).rows[0]; // RLS: solo imágenes del propio comercio
    if (!ok) throw new HttpError(400, 'IMAGEN_INVALIDA', 'La imagen indicada no existe');
  }
}

export async function updateProgram(c: Client, a: Actor, input: z.output<typeof programSchema>, ip?: string) {
  const prog = await activeProgram(c, a.shopId);
  const max = (await c.query<{ m: number }>('SELECT coalesce(max(stamps_required),0)::int AS m FROM rewards WHERE program_id = $1 AND active', [prog.id])).rows[0].m;
  if (input.totalStamps < max) throw new HttpError(409, 'PREMIOS_EXCEDEN_SELLOS', `Hay un premio que requiere ${max} sellos. Bajá ese premio antes de reducir la tarjeta.`);
  await assertOwnAssets(c, [input.logoUrl, input.cardImageUrl]);
  const before = (await c.query('SELECT name, display_name, primary_color, secondary_color, total_stamps, reveal_rewards, logo_url, card_image_url FROM programs WHERE id = $1', [prog.id])).rows[0];
  const r = await c.query(
    `UPDATE programs SET name=$2, display_name=$3, primary_color=$4, secondary_color=$5, description=$6, welcome_text=$7, terms=$8,
       total_stamps=$9, reveal_rewards=$10, logo_url=$11, card_image_url=$12, min_minutes_between_stamps=$13, max_stamps_per_day=$14 WHERE id = $1`,
    [prog.id, input.name, input.displayName, input.primaryColor, input.secondaryColor, input.description, input.welcomeText, input.terms, input.totalStamps, input.revealRewards, input.logoUrl, input.cardImageUrl, input.minMinutesBetweenStamps, input.maxStampsPerDay]);
  if (!r.rowCount) throw forbidden(); // el cajero no puede editar (RLS)
  await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'PROGRAM_UPDATED', entity: 'program', entityId: prog.id, before, after: { ...input, description: undefined, terms: undefined, welcomeText: undefined }, ip });
  return { ok: true };
}

export async function saveReward(c: Client, a: Actor, id: string | null, input: z.output<typeof rewardSchema>, ip?: string) {
  const prog = await activeProgram(c, a.shopId);
  if (input.active && input.stampsRequired > prog.total_stamps) throw new HttpError(400, 'SELLOS_INVALIDOS', `El premio no puede pedir más de ${prog.total_stamps} sellos (el tamaño de la tarjeta).`);
  await assertOwnAssets(c, [input.imageUrl]);
  const vals = [input.name, input.description, input.redeemConditions, input.stampsRequired, input.imageUrl, input.active];
  if (!id) {
    const r = await c.query<{ id: string }>(`INSERT INTO rewards (shop_id, program_id, name, description, redeem_conditions, stamps_required, image_url, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [a.shopId, prog.id, ...vals]);
    await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'REWARD_CREATED', entity: 'reward', entityId: r.rows[0].id, after: { name: input.name, stamps: input.stampsRequired }, ip });
    return { id: r.rows[0].id };
  }
  const before = (await c.query('SELECT name, stamps_required, active FROM rewards WHERE id = $1', [id])).rows[0];
  if (!before) throw new HttpError(404, 'PREMIO_NO_ENCONTRADO', 'Premio no encontrado');
  const r = await c.query(`UPDATE rewards SET name=$2, description=$3, redeem_conditions=$4, stamps_required=$5, image_url=$6, active=$7 WHERE id=$1`, [id, ...vals]);
  if (!r.rowCount) throw forbidden();
  await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'REWARD_UPDATED', entity: 'reward', entityId: id, before, after: { name: input.name, stamps_required: input.stampsRequired, active: input.active }, ip });
  return { id };
}

const MAX_IMG = 512 * 1024;
export function sniffImage(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}
export async function uploadAsset(c: Client, a: Actor, bytes: Uint8Array) {
  if (bytes.length === 0) throw new HttpError(400, 'IMAGEN_INVALIDA', 'Archivo vacío');
  if (bytes.length > MAX_IMG) throw new HttpError(413, 'IMAGEN_GRANDE', 'La imagen supera los 500 KB. Reducila e intentá de nuevo.');
  const mime = sniffImage(bytes); // se valida el contenido real, no la extensión ni el tipo declarado
  if (!mime) throw new HttpError(400, 'IMAGEN_INVALIDA', 'Solo se aceptan imágenes PNG, JPG o WebP');
  const r = await c.query<{ id: string }>('INSERT INTO assets (shop_id, mime, bytes) VALUES ($1,$2,$3) RETURNING id', [a.shopId, mime, Buffer.from(bytes)]);
  return { url: `/api/assets/${r.rows[0].id}` };
}

export async function setCardStatus(c: Client, a: Actor, cardId: string, op: 'block' | 'unblock', ip?: string) {
  const status = op === 'block' ? 'BLOCKED' : 'ACTIVE';
  const r = await c.query('UPDATE cards SET status = $2 WHERE id = $1 RETURNING id', [cardId, status]); // RLS: solo el dueño, solo su comercio
  if (!r.rowCount) throw new HttpError(404, 'CLIENTE_NO_ENCONTRADO', 'Cliente no encontrado o sin permiso');
  await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: op === 'block' ? 'CUSTOMER_BLOCKED' : 'CUSTOMER_UNBLOCKED', entity: 'card', entityId: cardId, after: { status }, ip });
  return { ok: true, status };
}

export async function regenerateQr(c: Client, a: Actor, ip?: string) {
  const code = randomBytes(9).toString('base64url');
  await c.query('UPDATE shop_qr SET active = false WHERE shop_id = $1 AND active', [a.shopId]);
  await c.query(`INSERT INTO shop_qr (shop_id, code, version) VALUES ($1,$2, coalesce((SELECT max(version) FROM shop_qr WHERE shop_id = $1),0) + 1)`, [a.shopId, code]);
  await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'QR_REGENERATED', entity: 'shop_qr', ip });
  return { code };
}

export async function createCashier(c: Client, a: Actor, input: z.output<typeof cashierSchema>, ip?: string) {
  const password = input.password ?? genPassword();
  const hash = await hashSecret(password);
  try {
    const id = (await c.query<{ owner_create_cashier: string }>('SELECT owner_create_cashier($1,$2,$3)', [input.email, input.name, hash])).rows[0].owner_create_cashier;
    await audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action: 'CASHIER_CREATED', entity: 'user', entityId: id, after: { email: input.email.toLowerCase() }, ip });
    return { id, email: input.email.toLowerCase(), password: input.password ? null : password };
  } catch (e: any) {
    if (e?.code === '23505') throw new HttpError(409, 'EMAIL_EN_USO', 'Ya existe un usuario con ese email');
    throw e;
  }
}

export async function applyCashierOp(c: Client, a: Actor, userId: string, op: z.output<typeof cashierOpSchema>, ip?: string) {
  const log = (action: string) => audit(c, { shopId: a.shopId, actorType: 'STAFF', actorId: a.userId, action, entity: 'user', entityId: userId, ip });
  if (op.op === 'reset_password') {
    const password = op.password ?? genPassword();
    await c.query('SELECT owner_set_cashier_password($1,$2)', [userId, await hashSecret(password)]);
    await log('CASHIER_PASSWORD_RESET');
    return { ok: true, password: op.password ? null : password };
  }
  const active = op.op === 'activate';
  const r = await c.query(`UPDATE shop_members SET active = $2 WHERE user_id = $1 AND role = 'CASHIER' RETURNING id`, [userId, active]);
  if (!r.rowCount) throw new HttpError(404, 'CAJERO_NO_ENCONTRADO', 'Cajero no encontrado o sin permiso');
  await log(active ? 'CASHIER_ACTIVATED' : 'CASHIER_DEACTIVATED');
  return { ok: true };
}
