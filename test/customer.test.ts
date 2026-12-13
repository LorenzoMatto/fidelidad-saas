import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';
import { createShop, createShopSchema } from '@/lib/admin-service';
import * as S from '@/lib/shop-service';
import { cardView, myCards, myProfile, shapeRewards, type RewardRow } from '@/lib/customer-queries';
import { changePin, updateName } from '@/lib/customer-service';
import { customerLogin, customerRegister, validateSession } from '@/lib/auth-service';

let pool: DbPool; let db: any; let admin: string; let sup: Ctx;
const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
const as = <T>(ctx: Ctx, fn: (c: any) => Promise<T>) => withContext(pool, ctx, fn);
const R = (id: string, n: number, name = `Premio ${n}`, active = true): RewardRow => ({ id, name, description: 'desc', redeem_conditions: 'cond', image_url: null, stamps_required: n, active });

describe('shapeRewards (lo que ve el cliente)', () => {
  const rewards = [R('a', 3, 'Café gratis'), R('b', 6, 'Descuento 20%'), R('c', 10, 'Producto gratis'), R('x', 4, 'Inactivo', false)];
  it('premios visibles: disponibles, bloqueados con nombre y canjeados', () => {
    const v = shapeRewards({ rewards, stamps: 6, redeemedIds: new Set(['a']), reveal: true });
    expect(v.map((r) => [r.name, r.state])).toEqual([['Café gratis', 'redeemed'], ['Descuento 20%', 'available'], ['Producto gratis', 'locked']]);
    expect(v[2].remaining).toBe(4);
  });
  it('premios ocultos: no revela nombres ni detalles de lo que aún no alcanzó, solo el siguiente objetivo', () => {
    const v = shapeRewards({ rewards, stamps: 4, redeemedIds: new Set(), reveal: false });
    expect(v.map((r) => r.state)).toEqual(['available', 'hidden']);
    const hidden = v[1];
    expect(hidden).toMatchObject({ name: null, description: null, conditions: null, imageUrl: null, stampsRequired: 6, remaining: 2 });
    expect(JSON.stringify(v)).not.toMatch(/Descuento|Producto gratis/);
  });
  it('un premio desactivado no aparece, salvo que ya haya sido canjeado', () => {
    expect(shapeRewards({ rewards, stamps: 5, redeemedIds: new Set(), reveal: true }).map((r) => r.id)).not.toContain('x');
    expect(shapeRewards({ rewards, stamps: 5, redeemedIds: new Set(['x']), reveal: true }).find((r) => r.id === 'x')?.state).toBe('redeemed');
  });
});

describe('tarjetas del cliente', () => {
  let shopA: any; let shopB: any; let juan: string; let ana: string; let cardA: string; let cardB: string; let cardAna: string; let staffA: string;
  const juanCtx = (): Ctx => ({ kind: 'CUSTOMER', customerId: juan });
  beforeAll(async () => {
    ({ pool, db } = await setupDb());
    admin = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root','h','SUPER_ADMIN') RETURNING id`))[0].id;
    sup = { kind: 'SUPER_ADMIN', userId: admin };
    const mk = (name: string, email: string) => as(sup, (c) => createShop(c, admin, createShopSchema.parse({ name, trialDays: 15, ownerName: 'Dueño', ownerEmail: email, totalStamps: 6 })));
    shopA = await mk('Café A', 'a@x.py'); shopB = await mk('Panadería B', 'b@x.py');
    staffA = (await q(`SELECT id FROM users WHERE email = 'a@x.py'`))[0].id;
    const ownerA: Ctx = { kind: 'STAFF', userId: staffA, shopId: shopA.shopId, memberRole: 'OWNER' };
    await as(ownerA, (c) => S.saveReward(c, { userId: staffA, shopId: shopA.shopId }, null, S.rewardSchema.parse({ name: 'Café gratis', stampsRequired: 3 })));
    await as(ownerA, (c) => S.updateProgram(c, { userId: staffA, shopId: shopA.shopId }, S.programSchema.parse({ name: 'Club A', displayName: 'Café A', primaryColor: '#112233', secondaryColor: '#ffeecc', totalStamps: 6, revealRewards: false })));
    const j = await customerRegister(pool, { name: 'Juan', phone: '595981123456', pin: '482916', shopCode: shopA.qrCode }, { ip: '1.1.1.1' }); juan = j.customerId; cardA = j.card!.cardId;
    cardB = (await customerLogin(pool, { phone: '595981123456', pin: '482916', shopCode: shopB.qrCode }, { ip: '1.1.1.1' })).card!.cardId;
    const a = await customerRegister(pool, { name: 'Ana', phone: '595982000111', pin: '739154', shopCode: shopA.qrCode }, { ip: '2.2.2.2' }); ana = a.customerId; cardAna = a.card!.cardId;
    const stamp = (card: string, cust: string, key: string) => as({ kind: 'STAFF', userId: staffA, shopId: shopA.shopId, memberRole: 'OWNER' }, (c) =>
      c.query(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$4,1,$5)`, [shopA.shopId, card, cust, staffA, key]));
    for (const k of ['1', '2', '3']) await stamp(cardA, juan, `j${k}`);
    await stamp(cardAna, ana, 'a1');
  });

  it('una sola cuenta ve sus tarjetas de distintos comercios, independientes entre sí', async () => {
    const cards = await as(juanCtx(), myCards);
    expect(cards.map((c) => [c.shop_name, c.stamps_current])).toEqual([['Café A', 3], ['Panadería B', 0]]);
    expect(cards[0]).toMatchObject({ available_rewards: 1, next_goal: 6, total_stamps: 6 });
    expect(cards[1]).toMatchObject({ available_rewards: 0, next_goal: 6 });
  });
  it('no puede ver tarjetas, sellos ni historial de otros clientes', async () => {
    expect(await as(juanCtx(), (c) => cardView(c, cardAna))).toBeNull();
    expect((await as({ kind: 'CUSTOMER', customerId: ana }, myCards)).map((c) => c.stamps_current)).toEqual([1]);
    expect(((await as(juanCtx(), (c) => c.query('SELECT * FROM stamp_ledger').then((r: any) => r.rows))) as any[]).every((r: any) => r.customer_id === juan)).toBe(true);
  });
  it('el detalle respeta la regla de premios ocultos y no filtra datos del comercio', async () => {
    const v = (await as(juanCtx(), (c) => cardView(c, cardA)))!;
    expect(v).toMatchObject({ stamps: 3, total: 6, nextGoal: 6, shop: { name: 'Café A', writable: true } });
    expect(v.rewards.map((r) => r.state)).toEqual(['available', 'hidden']); // el de 6 sellos ("Premio") sigue oculto
    expect(JSON.stringify(v)).not.toMatch(/"Premio"/);
    expect(v.movements).toHaveLength(3);
    expect(JSON.stringify(v)).not.toMatch(/staff|email|phone|idempotency/i);
  });
  it('el cliente no puede escribir sellos, canjes ni modificar tarjetas', async () => {
    await expect(as(juanCtx(), (c) => c.query(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$3,1,'hack')`, [shopA.shopId, cardA, juan]))).rejects.toThrow();
    await expect(as(juanCtx(), (c) => c.query(`UPDATE cards SET stamps_current = 6 WHERE id = $1`, [cardA]))).rejects.toThrow();
    await expect(as(juanCtx(), (c) => c.query(`UPDATE customers SET phone = '595981999999' WHERE id = $1`, [juan]))).rejects.toThrow(/permission denied/);
  });
  it('muestra aviso cuando el comercio no puede entregar sellos, pero conserva los sellos', async () => {
    await q(`UPDATE shops SET status = 'SUSPENDED' WHERE id = $1`, [shopA.shopId]);
    const v = (await as(juanCtx(), (c) => cardView(c, cardA)))!;
    expect(v.shop.writable).toBe(false); expect(v.stamps).toBe(3);
    await q(`UPDATE shops SET status = 'ACTIVE' WHERE id = $1`, [shopA.shopId]);
  });
  it('un canje previo se refleja como canjeado y aparece en el historial', async () => {
    const reward = (await q(`SELECT id FROM rewards WHERE shop_id = $1 AND stamps_required = 3`, [shopA.shopId]))[0].id;
    await q(`INSERT INTO redemptions (shop_id, card_id, customer_id, reward_id, staff_id, cycle) VALUES ($1,$2,$3,$4,$5,1)`, [shopA.shopId, cardA, juan, reward, staffA]);
    const v = (await as(juanCtx(), (c) => cardView(c, cardA)))!;
    expect(v.rewards[0].state).toBe('redeemed'); expect(v.redemptions[0].reward).toBe('Café gratis');
    expect((await as(juanCtx(), myCards))[0].available_rewards).toBe(0);
  });
});

describe('perfil del cliente', () => {
  it('cambia el nombre, pero no puede cambiar el teléfono', async () => {
    const auth = (await validateSession(pool, (await customerLogin(pool, { phone: '595981123456', pin: '482916' }, { ip: '3.3.3.3' })).sid))!;
    await updateName(pool, auth, { name: 'Juan Pérez' });
    expect((await as(auth.ctx, myProfile))).toMatchObject({ name: 'Juan Pérez', phone: '595981123456' });
  });
  it('cambiar el PIN exige el actual, cierra las otras sesiones y conserva la actual', async () => {
    const s1 = await customerLogin(pool, { phone: '595981123456', pin: '482916' }, { ip: '4.4.4.1' });
    const s2 = await customerLogin(pool, { phone: '595981123456', pin: '482916' }, { ip: '4.4.4.2' });
    const auth = (await validateSession(pool, s1.sid))!;
    await expect(changePin(pool, auth, { currentPin: '000099', newPin: '951753' }, '4.4.4.1')).rejects.toMatchObject({ code: 'PIN_INCORRECTO' });
    await expect(changePin(pool, auth, { currentPin: '482916', newPin: '482916' }, '4.4.4.1')).rejects.toMatchObject({ code: 'PIN_IGUAL' });
    await changePin(pool, auth, { currentPin: '482916', newPin: '951753' }, '4.4.4.1');
    expect(await validateSession(pool, s1.sid)).not.toBeNull();
    expect(await validateSession(pool, s2.sid)).toBeNull();
    await expect(customerLogin(pool, { phone: '595981123456', pin: '482916' }, { ip: '4.4.4.3' })).rejects.toMatchObject({ status: 401 });
    expect((await customerLogin(pool, { phone: '595981123456', pin: '951753' }, { ip: '4.4.4.4' })).customerId).toBeTruthy();
  });
  it('intentos repetidos de PIN actual incorrecto se bloquean', async () => {
    const auth = (await validateSession(pool, (await customerLogin(pool, { phone: '595982000111', pin: '739154' }, { ip: '5.5.5.5' })).sid))!;
    for (let i = 0; i < 5; i++) await changePin(pool, auth, { currentPin: '000099', newPin: '951753' }, '5.5.5.5').catch(() => {});
    await expect(changePin(pool, auth, { currentPin: '739154', newPin: '951753' }, '5.5.5.5')).rejects.toMatchObject({ status: 429 });
  });
});
