import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb, seedBasics } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';

let pool: DbPool; let db: any; let s: Awaited<ReturnType<typeof seedBasics>>;
beforeAll(async () => { ({ pool, db } = await setupDb()); s = await seedBasics(db); });

const staffA = (): Ctx => ({ kind: 'STAFF', userId: s.ownerA, shopId: s.A, memberRole: 'OWNER' });
const cashierA = (): Ctx => ({ kind: 'STAFF', userId: s.cashA, shopId: s.A, memberRole: 'CASHIER' });
const customer1 = (): Ctx => ({ kind: 'CUSTOMER', customerId: s.c1 });
const rows = (ctx: Ctx, sql: string, p: unknown[] = []) => withContext(pool, ctx, async (c) => (await c.query(sql, p)).rows);

describe('aislamiento multi-tenant (RLS)', () => {
  it('sin sesión no se ve ningún dato', async () => {
    for (const t of ['shops', 'cards', 'programs', 'stamp_ledger', 'customers']) expect(await rows({ kind: 'ANON' }, `SELECT id FROM ${t}`)).toHaveLength(0);
  });
  it('un comercio solo ve sus propias tarjetas y programas', async () => {
    const cards = await rows(staffA(), 'SELECT shop_id FROM cards');
    expect(cards).toHaveLength(1);
    expect(cards.every((r: any) => r.shop_id === s.A)).toBe(true);
    expect((await rows(staffA(), 'SELECT id FROM programs')).map((r: any) => r.id)).toEqual([s.pA]);
    expect(await rows(staffA(), 'SELECT id FROM shops WHERE id = $1', [s.B])).toHaveLength(0);
  });
  it('un comercio no puede crear datos en otro comercio', async () => {
    await expect(rows(staffA(), `INSERT INTO cards (shop_id,program_id,customer_id,public_code) VALUES ($1,$2,$3,'hack')`, [s.B, s.pB, s.c2])).rejects.toThrow();
  });
  it('un comercio no puede modificar tarjetas de otro (0 filas afectadas)', async () => {
    const r = await rows(staffA(), `UPDATE cards SET status = 'BLOCKED' WHERE shop_id = $1 RETURNING id`, [s.B]);
    expect(r).toHaveLength(0);
    await expect(rows(staffA(), `UPDATE cards SET stamps_current = 5 WHERE shop_id = $1`, [s.A])).rejects.toThrow(/permission denied/);
  });
  it('el cliente ve sus tarjetas de varios comercios con una sola cuenta, y no las de otros', async () => {
    const cards = await rows(customer1(), 'SELECT public_code FROM cards ORDER BY public_code');
    expect(cards.map((r: any) => r.public_code)).toEqual(['cA1', 'cB1']);
    const shops = await rows(customer1(), 'SELECT slug FROM shops ORDER BY slug');
    expect(shops.map((r: any) => r.slug)).toEqual(['shop-a', 'shop-b']);
  });
  it('el cliente no puede cambiar sus sellos ni crear tarjetas con sellos', async () => {
    await expect(rows(customer1(), 'UPDATE cards SET stamps_current = 99 RETURNING id')).rejects.toThrow(/permission denied/);
    await expect(rows(customer1(), `INSERT INTO cards (shop_id,program_id,customer_id,public_code,stamps_current) VALUES ($1,$2,$3,'x',3)`, [s.A, s.pA, s.c2])).rejects.toThrow();
  });
  it('el cajero no puede editar el programa; el dueño sí', async () => {
    expect(await rows(cashierA(), `UPDATE programs SET name = 'X' WHERE id = $1 RETURNING id`, [s.pA])).toHaveLength(0);
    expect(await rows(staffA(), `UPDATE programs SET name = 'Y' WHERE id = $1 RETURNING id`, [s.pA])).toHaveLength(1);
  });
  it('el super admin ve todo', async () => {
    expect(await rows({ kind: 'SUPER_ADMIN', userId: s.admin }, 'SELECT id FROM shops')).toHaveLength(2);
  });
  it('app_user nunca puede leer password_hash ni pin_hash', async () => {
    await expect(rows(staffA(), 'SELECT password_hash FROM users')).rejects.toThrow();
    await expect(rows(customer1(), 'SELECT pin_hash FROM customers')).rejects.toThrow();
  });
});

describe('sellos: integridad y suscripción', () => {
  const addStamp = (ctx: Ctx, shop: string, card: string, cust: string, staff: string, key: string) =>
    rows(ctx, `INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$4,1,$5)`, [shop, card, cust, staff, key]);

  it('registra el movimiento con el usuario que lo hizo y rechaza claves duplicadas', async () => {
    await addStamp(cashierA(), s.A, s.cardA1, s.c1, s.cashA, 'k1');
    await expect(addStamp(cashierA(), s.A, s.cardA1, s.c1, s.cashA, 'k1')).rejects.toThrow();
  });
  it('no se puede registrar un movimiento a nombre de otro usuario', async () => {
    await expect(addStamp(cashierA(), s.A, s.cardA1, s.c1, s.ownerA, 'k2')).rejects.toThrow();
  });
  it('los sellos de un comercio no pueden asociarse a la tarjeta de otro comercio', async () => {
    await expect(addStamp(staffA(), s.A, s.cardB1, s.c1, s.ownerA, 'k3')).rejects.toThrow();
  });
  it('el ledger es inmutable (ni update ni delete, ni siquiera el propietario)', async () => {
    await expect(db.query(`UPDATE stamp_ledger SET delta = 5`)).rejects.toThrow(/solo inserción/);
    await expect(db.query(`DELETE FROM stamp_ledger`)).rejects.toThrow(/solo inserción/);
    await db.query(`INSERT INTO audit_logs (actor_type, action) VALUES ('SYSTEM','TEST')`);
    await expect(db.query(`DELETE FROM audit_logs`)).rejects.toThrow(/solo inserción/);
  });
  it('un comercio suspendido no puede entregar sellos pero conserva su historial', async () => {
    await db.query(`UPDATE shops SET status = 'SUSPENDED' WHERE id = $1`, [s.A]);
    await expect(addStamp(cashierA(), s.A, s.cardA1, s.c1, s.cashA, 'k4')).rejects.toThrow();
    expect((await rows(staffA(), 'SELECT * FROM stamp_ledger')).length).toBeGreaterThan(0);
    expect(await rows(staffA(), 'SELECT * FROM cards')).toHaveLength(1);
  });
  it('un comercio con acceso vencido (fecha) también queda bloqueado', async () => {
    await db.query(`UPDATE shops SET status = 'ACTIVE', access_until = now() - interval '1 day' WHERE id = $1`, [s.A]);
    await expect(addStamp(cashierA(), s.A, s.cardA1, s.c1, s.cashA, 'k5')).rejects.toThrow();
    await db.query(`UPDATE shops SET access_until = now() + interval '5 days' WHERE id = $1`, [s.A]);
    await addStamp(cashierA(), s.A, s.cardA1, s.c1, s.cashA, 'k6'); // reactivado: vuelve a funcionar
  });
});
