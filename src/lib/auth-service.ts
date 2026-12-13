import { randomBytes } from 'node:crypto';
import { HttpError } from './errors';
import { withContext, type Client, type Ctx, type DbPool } from './db';
import { hashSecret, verifySecret, dummyVerify } from './password';
import { assertNotLimited, recordFailure, clearFailures } from './rate-limit';
import { audit } from './audit';

const STAFF_TTL_H = 12;
const CUSTOMER_TTL_H = 24 * 30;

export type Auth = {
  kind: 'SUPER_ADMIN' | 'OWNER' | 'CASHIER' | 'CUSTOMER' | 'NO_SHOP';
  sid: string; userId?: string; customerId?: string; shopId?: string; ctx: Ctx;
};
type Meta = { ip: string; ua?: string };

async function createSession(pool: DbPool, s: { type: 'USER' | 'CUSTOMER'; subjectId: string; shopId?: string | null; ttlH: number } & Meta) {
  return withContext(pool, { kind: 'ANON' }, async (c) => {
    const r = await c.query<{ id: string; expires_at: Date }>(
      `INSERT INTO sessions (subject_type, subject_id, shop_id, ip, user_agent, expires_at)
       VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval) RETURNING id, expires_at`,
      [s.type, s.subjectId, s.shopId ?? null, s.ip, s.ua?.slice(0, 300) ?? null, s.ttlH],
    );
    return { sid: r.rows[0].id, expiresAt: new Date(r.rows[0].expires_at) };
  });
}

export async function staffLogin(pool: DbPool, input: { email: string; password: string }, meta: Meta) {
  const email = input.email.toLowerCase();
  const buckets = [{ bucket: `staff:${email}`, max: 5 }, { bucket: `staff-ip:${meta.ip}`, max: 20 }];
  await assertNotLimited(pool, buckets);
  const user = await withContext(pool, { kind: 'ANON' }, async (c) =>
    (await c.query<{ id: string; name: string; password_hash: string; global_role: 'SUPER_ADMIN' | 'STAFF'; active: boolean }>(
      'SELECT * FROM auth_find_user($1)', [email])).rows[0]);
  const ok = user?.active ? await verifySecret(user.password_hash, input.password) : (await dummyVerify(input.password), false);
  if (!user || !ok) {
    await recordFailure(pool, buckets.map((b) => b.bucket));
    throw new HttpError(401, 'CREDENCIALES_INVALIDAS', 'Email o contraseña incorrectos');
  }
  await clearFailures(pool, [buckets[0].bucket]);

  if (user.global_role === 'SUPER_ADMIN') {
    const s = await createSession(pool, { type: 'USER', subjectId: user.id, ttlH: STAFF_TTL_H, ...meta });
    await withContext(pool, { kind: 'SUPER_ADMIN', userId: user.id }, (c) =>
      audit(c, { actorType: 'SUPER_ADMIN', actorId: user.id, action: 'LOGIN', ip: meta.ip }));
    return { ...s, role: 'SUPER_ADMIN' as const, name: user.name, shops: [] as Membership[], needsShop: false };
  }
  const shops = await memberships(pool, user.id);
  if (shops.length === 0) throw new HttpError(403, 'SIN_COMERCIO', 'Tu usuario no está asociado a ningún comercio');
  const shopId = shops.length === 1 ? shops[0].shop_id : null;
  const s = await createSession(pool, { type: 'USER', subjectId: user.id, shopId, ttlH: STAFF_TTL_H, ...meta });
  if (shopId) {
    await withContext(pool, { kind: 'STAFF', userId: user.id, shopId, memberRole: shops[0].member_role }, (c) =>
      audit(c, { shopId, actorType: 'STAFF', actorId: user.id, action: 'LOGIN', ip: meta.ip }));
  }
  return { ...s, role: shops.length === 1 ? shops[0].member_role : ('NO_SHOP' as const), name: user.name, shops, needsShop: !shopId };
}

export type Membership = { shop_id: string; shop_name: string; member_role: 'OWNER' | 'CASHIER'; shop_status: string };
export const memberships = (pool: DbPool, userId: string) =>
  withContext(pool, { kind: 'ANON' }, async (c) => (await c.query<Membership>('SELECT * FROM auth_memberships($1)', [userId])).rows);

export async function selectShop(pool: DbPool, a: Auth, shopId: string) {
  if (!a.userId || a.kind === 'SUPER_ADMIN' || a.kind === 'CUSTOMER') throw new HttpError(403, 'SIN_PERMISO');
  const m = (await memberships(pool, a.userId)).find((x) => x.shop_id === shopId);
  if (!m) throw new HttpError(403, 'SIN_PERMISO', 'No pertenecés a ese comercio');
  await withContext(pool, { kind: 'ANON' }, (c) =>
    c.query('UPDATE sessions SET shop_id = $1 WHERE id = $2 AND subject_id = $3', [shopId, a.sid, a.userId]));
  return m;
}

export async function validateSession(pool: DbPool, sid: string): Promise<Auth | null> {
  const row = await withContext(pool, { kind: 'ANON' }, async (c) =>
    (await c.query<{ subject_type: 'USER' | 'CUSTOMER'; subject_id: string; shop_id: string | null; global_role: string | null; member_role: 'OWNER' | 'CASHIER' | null }>(
      'SELECT * FROM auth_validate_session($1)', [sid])).rows[0]);
  if (!row) return null;
  if (row.subject_type === 'CUSTOMER') {
    return { kind: 'CUSTOMER', sid, customerId: row.subject_id, ctx: { kind: 'CUSTOMER', customerId: row.subject_id } };
  }
  if (row.global_role === 'SUPER_ADMIN') {
    return { kind: 'SUPER_ADMIN', sid, userId: row.subject_id, ctx: { kind: 'SUPER_ADMIN', userId: row.subject_id } };
  }
  if (!row.shop_id || !row.member_role) return { kind: 'NO_SHOP', sid, userId: row.subject_id, ctx: { kind: 'ANON' } };
  return {
    kind: row.member_role, sid, userId: row.subject_id, shopId: row.shop_id,
    ctx: { kind: 'STAFF', userId: row.subject_id, shopId: row.shop_id, memberRole: row.member_role },
  };
}

export const revokeSession = (pool: DbPool, sid: string) =>
  withContext(pool, { kind: 'ANON' }, (c) => c.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [sid]));

/** Asocia al cliente con el comercio del QR del local. No entrega sellos: solo crea su tarjeta (0 sellos). */
export async function joinShop(c: Client, customerId: string, shopCode: string, ip?: string) {
  const s = (await c.query<{ shop_id: string; program_id: string; writable: boolean }>('SELECT * FROM public_shop_by_code($1)', [shopCode])).rows[0];
  if (!s) throw new HttpError(404, 'COMERCIO_NO_ENCONTRADO', 'Código de comercio inválido');
  const ex = (await c.query<{ id: string; public_code: string }>('SELECT id, public_code FROM cards WHERE shop_id = $1 AND customer_id = $2', [s.shop_id, customerId])).rows[0];
  if (ex) return { shopId: s.shop_id, cardId: ex.id, publicCode: ex.public_code, created: false };
  if (!s.writable) throw new HttpError(403, 'COMERCIO_INACTIVO', 'Este comercio no está recibiendo nuevos clientes por el momento');
  const code = randomBytes(9).toString('base64url');
  const r = await c.query<{ id: string }>(
    'INSERT INTO cards (shop_id, program_id, customer_id, public_code) VALUES ($1,$2,$3,$4) RETURNING id', [s.shop_id, s.program_id, customerId, code])
    .catch((e: any) => { throw e?.code === '53400' ? new HttpError(403, 'COMERCIO_LLENO', 'Este comercio alcanzó el límite de clientes de su plan') : e; });
  await audit(c, { shopId: s.shop_id, actorType: 'CUSTOMER', actorId: customerId, action: 'CARD_CREATED', entity: 'card', entityId: r.rows[0].id, ip });
  return { shopId: s.shop_id, cardId: r.rows[0].id, publicCode: code, created: true };
}

export async function customerRegister(pool: DbPool, input: { name: string; phone: string; pin: string; shopCode?: string }, meta: Meta) {
  await assertNotLimited(pool, [{ bucket: `cust-reg-ip:${meta.ip}`, max: 10 }]);
  await recordFailure(pool, [`cust-reg-ip:${meta.ip}`]); // cada registro cuenta contra el límite por IP
  const pinHash = await hashSecret(input.pin);
  let id: string;
  try {
    id = await withContext(pool, { kind: 'ANON' }, async (c) =>
      (await c.query<{ auth_create_customer: string }>('SELECT auth_create_customer($1,$2,$3)', [input.name, input.phone, pinHash])).rows[0].auth_create_customer);
  } catch (e: any) {
    if (e?.code === '23505') throw new HttpError(409, 'TELEFONO_REGISTRADO', 'Ese número ya tiene una cuenta. Iniciá sesión.');
    throw e;
  }
  const s = await createSession(pool, { type: 'CUSTOMER', subjectId: id, ttlH: CUSTOMER_TTL_H, ...meta });
  const card = input.shopCode ? await withContext(pool, { kind: 'CUSTOMER', customerId: id }, (c) => joinShop(c, id, input.shopCode!, meta.ip)) : null;
  return { ...s, customerId: id, card };
}

export async function customerLogin(pool: DbPool, input: { phone: string; pin: string; shopCode?: string }, meta: Meta) {
  const buckets = [{ bucket: `cust:${input.phone}`, max: 5 }, { bucket: `cust-ip:${meta.ip}`, max: 20 }];
  await assertNotLimited(pool, buckets);
  const cust = await withContext(pool, { kind: 'ANON' }, async (c) =>
    (await c.query<{ id: string; pin_hash: string; blocked: boolean }>('SELECT * FROM auth_find_customer($1)', [input.phone])).rows[0]);
  const ok = cust && !cust.blocked ? await verifySecret(cust.pin_hash, input.pin) : (await dummyVerify(input.pin), false);
  if (!cust || !ok) {
    await recordFailure(pool, buckets.map((b) => b.bucket));
    throw new HttpError(401, 'CREDENCIALES_INVALIDAS', 'Teléfono o PIN incorrectos');
  }
  await clearFailures(pool, [buckets[0].bucket]);
  const s = await createSession(pool, { type: 'CUSTOMER', subjectId: cust.id, ttlH: CUSTOMER_TTL_H, ...meta });
  const card = input.shopCode ? await withContext(pool, { kind: 'CUSTOMER', customerId: cust.id }, (c) => joinShop(c, cust.id, input.shopCode!, meta.ip)) : null;
  return { ...s, customerId: cust.id, card };
}
