import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Client } from './db';
import { HttpError } from './errors';
import { audit } from './audit';
import { hashSecret } from './password';

/** Estado efectivo: una prueba o suscripción vencida se muestra como "Pendiente de pago" aunque el cron aún no la haya movido. */
export const EFFECTIVE_STATUS = `(CASE WHEN s.status IN ('TRIAL','ACTIVE') AND s.access_until IS NOT NULL AND s.access_until <= now() THEN 'PENDING_PAYMENT'::shop_status ELSE s.status END)`;

export const slugify = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const genPassword = () => randomBytes(9).toString('base64url');
const blank = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), s.optional());

export const createShopSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: blank(z.string().trim().regex(/^[a-z0-9-]{2,60}$/, 'El identificador solo admite minúsculas, números y guiones')),
  planId: blank(z.string().uuid()),
  trialDays: z.coerce.number().int().min(0).max(365),
  ownerName: z.string().trim().min(2).max(100),
  ownerEmail: z.string().trim().email().max(200),
  ownerPassword: blank(z.string().min(8).max(100)),
  totalStamps: z.coerce.number().int().min(1).max(50).default(10),
});

export const shopOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('update'), name: z.string().trim().min(2).max(100), planId: blank(z.string().uuid()) }),
  z.object({ op: z.literal('status'), status: z.enum(['SUSPENDED', 'PENDING_PAYMENT', 'EXPIRED']), reason: blank(z.string().trim().max(300)) }),
  z.object({ op: z.literal('reactivate'), as: z.enum(['ACTIVE', 'TRIAL']) }),
  z.object({ op: z.literal('extend'), days: z.coerce.number().int().min(1).max(365) }),
  z.object({
    op: z.literal('payment'), amountPyg: z.coerce.number().int().min(0).max(1_000_000_000),
    method: z.enum(['Efectivo', 'Transferencia', 'Tarjeta', 'Otro']), months: z.coerce.number().int().min(1).max(24),
    planId: blank(z.string().uuid()), reactivate: z.coerce.boolean().default(true),
  }),
  z.object({ op: z.literal('reset_owner_password'), userId: z.string().uuid(), password: blank(z.string().min(8).max(100)) }),
]);
export type ShopOp = z.output<typeof shopOpSchema>;

export const planSchema = z.object({
  name: z.string().trim().min(2).max(60),
  pricePyg: z.coerce.number().int().min(0).max(1_000_000_000),
  maxCustomers: blank(z.coerce.number().int().min(1).max(10_000_000)),
  maxCashiers: blank(z.coerce.number().int().min(1).max(1000)),
  maxPrograms: blank(z.coerce.number().int().min(1).max(100)),
  graceDays: z.coerce.number().int().min(0).max(90).default(7),
  active: z.coerce.boolean().default(true),
});

const notFound = () => new HttpError(404, 'COMERCIO_NO_ENCONTRADO', 'Comercio no encontrado');

export async function createShop(c: Client, adminId: string, input: z.output<typeof createShopSchema>, ip?: string) {
  const slug = input.slug ?? slugify(input.name);
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) throw new HttpError(400, 'DATOS_INVALIDOS', 'No se pudo generar un identificador válido; indicá uno manualmente');
  const password = input.ownerPassword ?? genPassword();
  const hash = await hashSecret(password);
  try {
    const shop = (await c.query<{ id: string }>(
      `INSERT INTO shops (slug, name, status, access_until, plan_id)
       VALUES ($1,$2,$3, now() + make_interval(days => $4::int), $5) RETURNING id`,
      [slug, input.name, input.trialDays > 0 ? 'TRIAL' : 'PENDING_PAYMENT', input.trialDays, input.planId ?? null])).rows[0].id;
    if (input.trialDays > 0) {
      await c.query(`INSERT INTO subscriptions (shop_id, plan_id, kind, starts_at, ends_at, created_by)
        VALUES ($1,$2,'TRIAL', now(), now() + make_interval(days => $3::int), $4)`, [shop, input.planId ?? null, input.trialDays, adminId]);
    }
    const owner = (await c.query<{ admin_create_user: string }>('SELECT admin_create_user($1,$2,$3)', [input.ownerEmail, input.ownerName, hash])).rows[0].admin_create_user;
    await c.query(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1,$2,'OWNER')`, [shop, owner]);
    const prog = (await c.query<{ id: string }>(
      `INSERT INTO programs (shop_id, name, display_name, total_stamps, welcome_text)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [shop, `Club ${input.name}`, input.name, input.totalStamps, `Juntá ${input.totalStamps} sellos y ganá un premio en ${input.name}.`])).rows[0].id;
    await c.query(`INSERT INTO rewards (shop_id, program_id, name, stamps_required) VALUES ($1,$2,'Premio',$3)`, [shop, prog, input.totalStamps]);
    const qrCode = randomBytes(9).toString('base64url');
    await c.query('INSERT INTO shop_qr (shop_id, code) VALUES ($1,$2)', [shop, qrCode]);
    await audit(c, { shopId: shop, actorType: 'SUPER_ADMIN', actorId: adminId, action: 'SHOP_CREATED', entity: 'shop', entityId: shop, after: { slug, trialDays: input.trialDays, planId: input.planId ?? null }, ip });
    return { shopId: shop, slug, qrCode, ownerEmail: input.ownerEmail.toLowerCase(), ownerPassword: input.ownerPassword ? null : password };
  } catch (e: any) {
    if (e?.code === '23505') {
      if (String(e.constraint ?? e.message).includes('users_email')) throw new HttpError(409, 'EMAIL_EN_USO', 'Ya existe un usuario con ese email');
      throw new HttpError(409, 'SLUG_EN_USO', 'Ya existe un comercio con ese identificador');
    }
    throw e;
  }
}

type ShopRow = { id: string; name: string; status: string; access_until: Date | null; plan_id: string | null };
const getShop = async (c: Client, id: string) => {
  const s = (await c.query<ShopRow>('SELECT id, name, status, access_until, plan_id FROM shops WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!s) throw notFound();
  return s;
};

export async function applyShopOp(c: Client, adminId: string, shopId: string, op: ShopOp, ip?: string) {
  const before = await getShop(c, shopId);
  const log = (action: string, after: unknown, extra: Record<string, unknown> = {}) =>
    audit(c, { shopId, actorType: 'SUPER_ADMIN', actorId: adminId, action, entity: 'shop', entityId: shopId, before: { status: before.status, access_until: before.access_until, plan_id: before.plan_id, name: before.name, ...extra }, after, ip });

  switch (op.op) {
    case 'update': {
      await c.query('UPDATE shops SET name = $2, plan_id = $3 WHERE id = $1', [shopId, op.name, op.planId ?? null]);
      await log('SHOP_UPDATED', { name: op.name, plan_id: op.planId ?? null });
      return { ok: true };
    }
    case 'status': {
      await c.query('UPDATE shops SET status = $2 WHERE id = $1', [shopId, op.status]);
      await log('SHOP_STATUS_CHANGED', { status: op.status, reason: op.reason ?? null });
      return { ok: true };
    }
    case 'reactivate': {
      if (!before.access_until || new Date(before.access_until).getTime() <= Date.now()) {
        throw new HttpError(409, 'ACCESO_VENCIDO', 'El acceso está vencido. Extendé el acceso o registrá un pago antes de reactivar.');
      }
      await c.query('UPDATE shops SET status = $2 WHERE id = $1', [shopId, op.as]);
      await log('SHOP_REACTIVATED', { status: op.as });
      return { ok: true };
    }
    case 'extend': {
      const r = (await c.query<{ base: Date; until: Date }>(
        `SELECT greatest(now(), coalesce($1::timestamptz, now())) AS base,
                greatest(now(), coalesce($1::timestamptz, now())) + make_interval(days => $2::int) AS until`, [before.access_until, op.days])).rows[0];
      const status = ['TRIAL', 'PENDING_PAYMENT', 'EXPIRED'].includes(before.status) ? 'TRIAL' : before.status; // suspendido sigue suspendido
      await c.query('UPDATE shops SET access_until = $2, status = $3 WHERE id = $1', [shopId, r.until, status]);
      await c.query(`INSERT INTO subscriptions (shop_id, plan_id, kind, starts_at, ends_at, created_by) VALUES ($1,$2,'EXTENSION',$3,$4,$5)`, [shopId, before.plan_id, r.base, r.until, adminId]);
      await log('ACCESS_EXTENDED', { access_until: r.until, status, days: op.days });
      return { ok: true, accessUntil: r.until };
    }
    case 'payment': {
      const planId = op.planId ?? before.plan_id;
      const r = (await c.query<{ base: Date; until: Date }>(
        `SELECT greatest(now(), coalesce($1::timestamptz, now())) AS base,
                greatest(now(), coalesce($1::timestamptz, now())) + make_interval(months => $2::int) AS until`, [before.access_until, op.months])).rows[0];
      const status = before.status === 'SUSPENDED' && !op.reactivate ? 'SUSPENDED' : 'ACTIVE';
      await c.query(`INSERT INTO payments (shop_id, amount_pyg, method, period_start, period_end, registered_by) VALUES ($1,$2,$3,$4,$5,$6)`, [shopId, op.amountPyg, op.method, r.base, r.until, adminId]);
      await c.query(`INSERT INTO subscriptions (shop_id, plan_id, kind, starts_at, ends_at, created_by) VALUES ($1,$2,'PAID',$3,$4,$5)`, [shopId, planId, r.base, r.until, adminId]);
      await c.query('UPDATE shops SET access_until = $2, status = $3, plan_id = $4 WHERE id = $1', [shopId, r.until, status, planId]);
      await log('PAYMENT_REGISTERED', { status, access_until: r.until, amount_pyg: op.amountPyg, months: op.months, method: op.method });
      return { ok: true, accessUntil: r.until, status };
    }
    case 'reset_owner_password': {
      const m = (await c.query('SELECT 1 FROM shop_members WHERE shop_id = $1 AND user_id = $2', [shopId, op.userId])).rows[0];
      if (!m) throw new HttpError(404, 'USUARIO_NO_ENCONTRADO', 'Ese usuario no pertenece al comercio');
      const password = op.password ?? genPassword();
      await c.query('SELECT admin_set_password($1,$2)', [op.userId, await hashSecret(password)]);
      await log('OWNER_PASSWORD_RESET', { user_id: op.userId });
      return { ok: true, password: op.password ? null : password };
    }
  }
}

export async function savePlan(c: Client, adminId: string, id: string | null, p: z.output<typeof planSchema>, ip?: string) {
  const vals = [p.name, p.pricePyg, p.maxCustomers ?? null, p.maxCashiers ?? null, p.maxPrograms ?? null, p.active, p.graceDays];
  if (!id) {
    const r = (await c.query<{ id: string }>(`INSERT INTO plans (name, price_pyg, max_customers, max_cashiers, max_programs, active, grace_days) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, vals)).rows[0];
    await audit(c, { actorType: 'SUPER_ADMIN', actorId: adminId, action: 'PLAN_CREATED', entity: 'plan', entityId: r.id, after: p, ip });
    return { id: r.id };
  }
  const r = await c.query(`UPDATE plans SET name=$2, price_pyg=$3, max_customers=$4, max_cashiers=$5, max_programs=$6, active=$7, grace_days=$8 WHERE id=$1`, [id, ...vals]);
  if (!r.rowCount) throw new HttpError(404, 'PLAN_NO_ENCONTRADO', 'Plan no encontrado');
  await audit(c, { actorType: 'SUPER_ADMIN', actorId: adminId, action: 'PLAN_UPDATED', entity: 'plan', entityId: id, after: p, ip });
  return { id };
}
