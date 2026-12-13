import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';
import { createShop, createShopSchema } from '@/lib/admin-service';
import * as S from '@/lib/shop-service';
import { addStamps, identify, redeemReward, recentActivity, posCard, type Actor } from '@/lib/stamp-service';
import { signQrToken, verifyQrToken } from '@/lib/qr-token';
import { customerRegister } from '@/lib/auth-service';

let pool: DbPool; let db: any; let admin: string; let sup: Ctx;
const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
const as = <T>(ctx: Ctx, fn: (c: any) => Promise<T>) => withContext(pool, ctx, fn);
type Shop = { shopId: string; qr: string; owner: Actor; ownerCtx: Ctx; cashier: Actor; cashierCtx: Ctx };
let A: Shop; let B: Shop; let n = 0;
const key = () => `key-${++n}-${Math.random().toString(36).slice(2, 8)}`;
const phone = (i: number) => `5959${81000000 + i}`;

async function mkShop(name: string, email: string): Promise<Shop> {
  const r = await as(sup, (c) => createShop(c, admin, createShopSchema.parse({ name, trialDays: 15, ownerName: 'Dueño', ownerEmail: email, totalStamps: 6 })));
  const ownerId = (await q(`SELECT id FROM users WHERE email = $1`, [email]))[0].id;
  const owner: Actor = { userId: ownerId, shopId: r.shopId }; const ownerCtx: Ctx = { kind: 'STAFF', userId: ownerId, shopId: r.shopId, memberRole: 'OWNER' };
  const cash = await as(ownerCtx, (c) => S.createCashier(c, owner, S.cashierSchema.parse({ name: 'Caja', email: `caja-${r.slug}@x.py`, password: 'CajaSegura-1' })));
  await as(ownerCtx, (c) => S.saveReward(c, owner, null, S.rewardSchema.parse({ name: 'Café gratis', stampsRequired: 3 })));
  return { shopId: r.shopId, qr: r.qrCode, owner, ownerCtx, cashier: { userId: cash.id, shopId: r.shopId }, cashierCtx: { kind: 'STAFF', userId: cash.id, shopId: r.shopId, memberRole: 'CASHIER' } };
}
const setLimits = (s: Shop, min: number, max: number) => as(s.ownerCtx, (c) => S.updateProgram(c, s.owner, S.programSchema.parse({
  name: 'Club', displayName: 'Café', primaryColor: '#112233', secondaryColor: '#ffeecc', totalStamps: 6, revealRewards: true, minMinutesBetweenStamps: min, maxStampsPerDay: max })));
const join = async (s: Shop, i: number) => {
  const r = await customerRegister(pool, { name: `Cliente ${i}`, phone: phone(i), pin: '482916', shopCode: s.qr }, { ip: `9.9.${i}.1` });
  return { cardId: r.card!.cardId, customerId: r.customerId };
};
const stamp = (s: Shop, cardId: string, delta: 1 | 2 = 1, o: { key?: string; token?: string } = {}) =>
  as(s.cashierCtx, (c) => addStamps(c, s.cashier, { cardId, delta, idempotencyKey: o.key ?? key(), token: o.token }, '1.1.1.1'));
const redeem = (s: Shop, cardId: string, rewardId: string, token?: string) => as(s.cashierCtx, (c) => redeemReward(c, s.cashier, { cardId, rewardId, token }));
const tokenFor = async (cardId: string, s: Shop, ttl?: number) => (await signQrToken({ cardId, shopId: s.shopId }, ttl)).token;
const rewardId = async (s: Shop, stamps: number) => (await q(`SELECT id FROM rewards WHERE shop_id = $1 AND stamps_required = $2`, [s.shopId, stamps]))[0].id;
const stampsOf = async (cardId: string) => (await q('SELECT stamps_current, cycle FROM cards WHERE id = $1', [cardId]))[0];

beforeAll(async () => {
  process.env.SESSION_SECRET = 'x'.repeat(48);
  ({ pool, db } = await setupDb());
  admin = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root','h','SUPER_ADMIN') RETURNING id`))[0].id;
  sup = { kind: 'SUPER_ADMIN', userId: admin };
  A = await mkShop('Café A', 'a@x.py'); B = await mkShop('Café B', 'b@x.py');
  await setLimits(A, 0, 20);
});

describe('QR dinámico', () => {
  it('firma, expira y rechaza manipulaciones', async () => {
    const { cardId } = await join(A, 1);
    const { token } = await signQrToken({ cardId, shopId: A.shopId });
    expect(await verifyQrToken(token)).toMatchObject({ cardId, shopId: A.shopId });
    expect(token.length).toBeLessThan(420);
    await expect(verifyQrToken(token.slice(0, -2) + 'xx')).rejects.toMatchObject({ code: 'QR_INVALIDO' });
    await expect(verifyQrToken('esto.no.es-un-token-valido-123')).rejects.toMatchObject({ code: 'QR_INVALIDO' });
    await expect(verifyQrToken((await signQrToken({ cardId, shopId: A.shopId }, -5)).token)).rejects.toMatchObject({ code: 'QR_EXPIRADO' });
  });
});

describe('entrega de sellos', () => {
  let card: string; let cust: string;
  beforeAll(async () => { ({ cardId: card, customerId: cust } = await join(A, 2)); });

  it('suma con QR: registra cajero, método y auditoría', async () => {
    const r = await stamp(A, card, 1, { token: await tokenFor(card, A) });
    expect(r).toMatchObject({ duplicate: false, card: { stamps: 1 } });
    const row = (await q('SELECT staff_id, method, delta FROM stamp_ledger WHERE card_id = $1', [card]))[0];
    expect(row).toMatchObject({ staff_id: A.cashier.userId, method: 'QR', delta: 1 });
    expect((await q(`SELECT actor_id FROM audit_logs WHERE action = 'STAMP_ADDED' AND entity_id = $1`, [card]))[0].actor_id).toBe(A.cashier.userId);
  });
  it('doble clic / reintento con la misma clave no suma dos veces', async () => {
    const k = key();
    const a = await stamp(A, card, 1, { key: k }); const b = await stamp(A, card, 1, { key: k }); const c = await stamp(A, card, 1, { key: k });
    expect([a.duplicate, b.duplicate, c.duplicate]).toEqual([false, true, true]);
    expect(b.card.stamps).toBe(a.card.stamps);
    expect((await stampsOf(card)).stamps_current).toBe(2);
    await expect(stamp(A, card, 2, { key: k })).rejects.toMatchObject({ code: 'CLAVE_REUTILIZADA' });
  });
  it('un QR sirve una sola vez para sumar, aunque se cambie la clave', async () => {
    const t = await tokenFor(card, A);
    await stamp(A, card, 1, { token: t });
    await expect(stamp(A, card, 1, { token: t })).rejects.toMatchObject({ code: 'QR_USADO' });
    expect((await stampsOf(card)).stamps_current).toBe(3);
    const used = await as(A.cashierCtx, (c) => identify(c, A.cashier, { token: t }));
    expect(used.tokenUsed).toEqual({ STAMP: true, REDEEM: false });
  });
  it('QR vencido, manipulado, de otra tarjeta o de otro comercio se rechaza sin tocar el saldo', async () => {
    const other = await join(A, 3);
    await expect(stamp(A, card, 1, { token: await tokenFor(card, A, -5) })).rejects.toMatchObject({ code: 'QR_EXPIRADO' });
    await expect(stamp(A, card, 1, { token: await tokenFor(other.cardId, A) })).rejects.toMatchObject({ code: 'QR_NO_COINCIDE' });
    await expect(stamp(B, card, 1, { token: await tokenFor(card, A) })).rejects.toMatchObject({ code: 'QR_OTRO_COMERCIO' });
    const foreign = await tokenFor(card, A);
    await expect(as(B.cashierCtx, (c) => identify(c, B.cashier, { token: foreign }))).rejects.toMatchObject({ code: 'QR_OTRO_COMERCIO' });
    expect((await stampsOf(card)).stamps_current).toBe(3);
  });
  it('un cajero de otro comercio no puede identificar ni sumar a esta tarjeta', async () => {
    await expect(stamp(B, card, 1)).rejects.toMatchObject({ code: 'CLIENTE_NO_ENCONTRADO' });
    await expect(as(B.cashierCtx, (c) => identify(c, B.cashier, { query: '0981000002' }))).rejects.toMatchObject({ code: 'CLIENTE_NO_ENCONTRADO' });
    await expect(as(B.cashierCtx, (c) => posCard(c, card))).resolves.toBeNull();
  });
  it('ingreso manual por teléfono o código queda marcado como MANUAL', async () => {
    const byPhone = await as(A.cashierCtx, (c) => identify(c, A.cashier, { query: '0981 000002' }));
    expect(byPhone).toMatchObject({ method: 'MANUAL', card: { cardId: card, customerName: 'Cliente 2' } });
    expect(byPhone.card.phoneHint).toMatch(/\*\*/);
    const code = (await q('SELECT public_code FROM cards WHERE id = $1', [card]))[0].public_code;
    expect((await as(A.cashierCtx, (c) => identify(c, A.cashier, { query: code }))).card.cardId).toBe(card);
    await stamp(A, card, 1);
    expect((await q(`SELECT method FROM stamp_ledger WHERE card_id = $1 ORDER BY created_at DESC, id LIMIT 1`, [card]))[0].method).toBe('MANUAL');
  });
  it('no permite pasarse del tamaño de la tarjeta ni sumar a una completa', async () => {
    const c2 = await join(A, 4);
    await stamp(A, c2.cardId, 2); await stamp(A, c2.cardId, 2); await stamp(A, c2.cardId, 1);
    await expect(stamp(A, c2.cardId, 2)).rejects.toMatchObject({ code: 'EXCEDE_TARJETA' });
    await stamp(A, c2.cardId, 1);
    await expect(stamp(A, c2.cardId, 1)).rejects.toMatchObject({ code: 'TARJETA_COMPLETA' });
    // la base también lo impide aunque la app fallara
    await expect(as(A.cashierCtx, (c) => c.query(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$4,1,'cap-hack')`, [A.shopId, c2.cardId, c2.customerId, A.cashier.userId]))).rejects.toThrow(/no admite más sellos/);
  });
  it('espera mínima entre sellos y máximo diario', async () => {
    await setLimits(A, 5, 20);
    const c5 = await join(A, 5);
    await stamp(A, c5.cardId);
    const e = await stamp(A, c5.cardId).catch((x) => x);
    expect(e).toMatchObject({ code: 'DEMASIADO_PRONTO', status: 429 });
    expect((await as(A.cashierCtx, (c) => posCard(c, c5.cardId)))!.waitSeconds).toBeGreaterThan(0);
    await setLimits(A, 0, 2);
    const c6 = await join(A, 6);
    await stamp(A, c6.cardId); await stamp(A, c6.cardId);
    await expect(stamp(A, c6.cardId)).rejects.toMatchObject({ code: 'LIMITE_DIARIO' });
    await setLimits(A, 0, 20);
  });
  it('cliente bloqueado o comercio suspendido no reciben sellos', async () => {
    const c7 = await join(A, 7);
    await as(A.ownerCtx, (c) => S.setCardStatus(c, A.owner, c7.cardId, 'block'));
    await expect(stamp(A, c7.cardId)).rejects.toMatchObject({ code: 'TARJETA_BLOQUEADA' });
    await as(A.ownerCtx, (c) => S.setCardStatus(c, A.owner, c7.cardId, 'unblock'));
    await q(`UPDATE shops SET status = 'SUSPENDED' WHERE id = $1`, [A.shopId]);
    await expect(stamp(A, c7.cardId)).rejects.toMatchObject({ code: 'COMERCIO_INACTIVO' });
    await q(`UPDATE shops SET status = 'ACTIVE' WHERE id = $1`, [A.shopId]);
    await stamp(A, c7.cardId);
  });
  it('un cliente nunca puede sumarse sellos', async () => {
    await expect(as({ kind: 'CUSTOMER', customerId: cust }, (c) => c.query(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$3,1,'self')`, [A.shopId, card, cust]))).rejects.toThrow();
  });
});

describe('canje de premios y reinicio de ciclo', () => {
  let card: string; let cust: string;
  beforeAll(async () => { ({ cardId: card, customerId: cust } = await join(A, 20)); });

  it('no se puede canjear sin los sellos (app y base)', async () => {
    await stamp(A, card, 2);
    await expect(redeem(A, card, await rewardId(A, 3))).rejects.toMatchObject({ code: 'SELLOS_INSUFICIENTES' });
    await expect(as(A.cashierCtx, async (c) => c.query(`INSERT INTO redemptions (shop_id,card_id,customer_id,reward_id,staff_id,cycle) VALUES ($1,$2,$3,$4,$5,1)`, [A.shopId, card, cust, await rewardId(A, 3), A.cashier.userId]))).rejects.toThrow(/Sellos insuficientes/);
  });
  it('un premio de nivel intermedio se canjea sin reiniciar y no se repite', async () => {
    await stamp(A, card, 1);
    const r = await redeem(A, card, await rewardId(A, 3));
    expect(r).toMatchObject({ duplicate: false, card: { stamps: 3 } });
    expect(r.card.rewards.find((x) => x.stampsRequired === 3)!.state).toBe('redeemed');
    expect((await redeem(A, card, await rewardId(A, 3))).duplicate).toBe(true); // doble clic inmediato
    expect(await q('SELECT 1 FROM redemptions WHERE card_id = $1', [card])).toHaveLength(1);
    expect((await stampsOf(card)).cycle).toBe(1);
  });
  it('canjear el premio final reinicia la tarjeta con un movimiento de reinicio y ciclo nuevo', async () => {
    await stamp(A, card, 2); await stamp(A, card, 1);
    expect((await stampsOf(card)).stamps_current).toBe(6);
    const token = await tokenFor(card, A);
    const r = await redeem(A, card, await rewardId(A, 6), token);
    expect(r).toMatchObject({ reset: true, card: { stamps: 0 } });
    expect(await stampsOf(card)).toMatchObject({ stamps_current: 0, cycle: 2 });
    expect(await q(`SELECT delta, method FROM stamp_ledger WHERE card_id = $1 AND method = 'RESET'`, [card])).toEqual([{ delta: -6, method: 'RESET' }]);
    expect(await q('SELECT 1 FROM redemptions WHERE card_id = $1', [card])).toHaveLength(2); // el historial se conserva
    await expect(redeem(A, card, await rewardId(A, 6), token)).rejects.toMatchObject({ code: 'SELLOS_INSUFICIENTES' });
  });
  it('en el ciclo nuevo los premios vuelven a estar bloqueados y se pueden ganar de nuevo', async () => {
    const v = (await as(A.cashierCtx, (c) => posCard(c, card)))!;
    expect(v.rewards.map((x) => x.state)).toEqual(['locked', 'locked']);
    await stamp(A, card, 2); await stamp(A, card, 1);
    expect((await redeem(A, card, await rewardId(A, 3))).card.stamps).toBe(3);
  });
  it('el QR sirve una vez para canjear', async () => {
    const c8 = await join(A, 21);
    await stamp(A, c8.cardId, 2); await stamp(A, c8.cardId, 1);
    const t = await tokenFor(c8.cardId, A);
    await redeem(A, c8.cardId, await rewardId(A, 3), t);
    await stamp(A, c8.cardId, 2); await stamp(A, c8.cardId, 1);
    await expect(redeem(A, c8.cardId, await rewardId(A, 6), t)).rejects.toMatchObject({ code: 'QR_USADO' });
  });
  it('un comercio no puede canjear premios de otro ni de otra tarjeta', async () => {
    await expect(redeem(B, card, await rewardId(A, 3))).rejects.toMatchObject({ code: 'CLIENTE_NO_ENCONTRADO' });
    const cb = await join(B, 30);
    await expect(redeem(B, cb.cardId, await rewardId(A, 3))).rejects.toMatchObject({ code: 'PREMIO_NO_DISPONIBLE' });
  });
});

describe('integridad general', () => {
  it('el saldo de cada tarjeta siempre coincide con la suma de su historial', async () => {
    const rows = await q(`SELECT c.id, c.stamps_current, coalesce(sum(l.delta),0)::int AS total FROM cards c LEFT JOIN stamp_ledger l ON l.card_id = c.id GROUP BY c.id`);
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) expect(r.stamps_current).toBe(r.total);
  });
  it('la actividad reciente del local muestra solo movimientos reales y de su comercio', async () => {
    const a = await as(A.cashierCtx, (c) => recentActivity(c, 5));
    expect(a).toHaveLength(5);
    expect(a.every((x) => x.type === 'REDEEM' || x.detail !== 'RESET')).toBe(true);
    const b = await as(B.cashierCtx, (c) => recentActivity(c, 5));
    expect(b.every((x) => !['Cliente 2', 'Cliente 20'].includes(x.customer))).toBe(true);
  });
});
