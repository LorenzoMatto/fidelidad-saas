import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';
import { applyShopOp, createShop, createShopSchema, savePlan, planSchema, shopOpSchema } from '@/lib/admin-service';
import { runSweep, shopNotifications, markNotificationsRead } from '@/lib/sweep';
import { shopDetail } from '@/lib/admin-queries';
import * as S from '@/lib/shop-service';
import { addStamps } from '@/lib/stamp-service';
import { customerRegister } from '@/lib/auth-service';

let pool: DbPool; let db: any; let admin: string; let sup: Ctx; let planShort: string; let planLong: string;
const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
const as = <T>(ctx: Ctx, fn: (c: any) => Promise<T>) => withContext(pool, ctx, fn);
let n = 0;
async function mkShop(name: string, plan?: string) {
  const email = `d${++n}@x.py`;
  const r = await as(sup, (c) => createShop(c, admin, createShopSchema.parse({ name, trialDays: 15, ownerName: 'Dueño', ownerEmail: email, planId: plan, totalStamps: 6 })));
  const owner = (await q(`SELECT id FROM users WHERE email = $1`, [email]))[0].id;
  const ctx: Ctx = { kind: 'STAFF', userId: owner, shopId: r.shopId, memberRole: 'OWNER' };
  return { id: r.shopId, qr: r.qrCode, owner, ctx, actor: { userId: owner, shopId: r.shopId } };
}
const setAccess = (id: string, interval: string, status = 'TRIAL') => q(`UPDATE shops SET access_until = now() + $2::interval, status = $3 WHERE id = $1`, [id, interval, status]);
const status = async (id: string) => (await q('SELECT status::text AS s FROM shops WHERE id = $1', [id]))[0].s as string;
const SYS = { kind: 'SYSTEM' } as const;

beforeAll(async () => {
  ({ pool, db } = await setupDb());
  admin = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root','h','SUPER_ADMIN') RETURNING id`))[0].id;
  sup = { kind: 'SUPER_ADMIN', userId: admin };
  planShort = (await as(sup, (c) => savePlan(c, admin, null, planSchema.parse({ name: 'Corto', pricePyg: 1, graceDays: 7 })))).id;
  planLong = (await as(sup, (c) => savePlan(c, admin, null, planSchema.parse({ name: 'Largo', pricePyg: 1, graceDays: 30 })))).id;
});

describe('vencimiento automático', () => {
  it('una prueba vencida pasa a pendiente de pago, con auditoría del sistema y aviso', async () => {
    const s = await mkShop('Vence ya', planShort); await setAccess(s.id, '-1 hour');
    const r = await runSweep(pool, SYS);
    expect(r.expired).toBe(1);
    expect(await status(s.id)).toBe('PENDING_PAYMENT');
    const log = (await q(`SELECT actor_type, after FROM audit_logs WHERE shop_id = $1 AND action = 'SHOP_STATUS_CHANGED'`, [s.id]))[0];
    expect(log).toMatchObject({ actor_type: 'SYSTEM', after: { status: 'PENDING_PAYMENT', reason: 'Vencimiento automático' } });
    const notes = await as(s.ctx, shopNotifications);
    expect(notes.map((x) => x.type)).toEqual(['ACCESS_EXPIRED']);
  });
  it('es idempotente: una segunda ejecución no repite cambios ni avisos', async () => {
    const again = await runSweep(pool, SYS);
    expect(again).toMatchObject({ expired: 0, lapsed: 0 });
  });
  it('tras el período de gracia pasa a vencido; con más gracia sigue pendiente', async () => {
    const a = await mkShop('Gracia corta', planShort); const b = await mkShop('Gracia larga', planLong);
    await setAccess(a.id, '-8 days', 'PENDING_PAYMENT'); await setAccess(b.id, '-8 days', 'PENDING_PAYMENT');
    const r = await runSweep(pool, SYS);
    expect(r.lapsed).toBe(1);
    expect(await status(a.id)).toBe('EXPIRED'); expect(await status(b.id)).toBe('PENDING_PAYMENT');
  });
  it('un comercio suspendido por el administrador no se toca', async () => {
    const s = await mkShop('Suspendido'); await setAccess(s.id, '-30 days', 'SUSPENDED');
    await runSweep(pool, SYS);
    expect(await status(s.id)).toBe('SUSPENDED');
  });
  it('avisa una sola vez a quienes vencen en 3 días o menos', async () => {
    const soon = await mkShop('Por vencer'); const far = await mkShop('Lejano');
    await setAccess(soon.id, '2 days'); await setAccess(far.id, '20 days');
    expect((await runSweep(pool, SYS)).warned).toBe(1);
    expect((await runSweep(pool, SYS)).warned).toBe(0);
    expect((await as(soon.ctx, shopNotifications)).map((x) => x.type)).toEqual(['EXPIRING_SOON']);
    expect(await as(far.ctx, shopNotifications)).toHaveLength(0);
  });
  it('cada comercio ve solo sus avisos y puede marcarlos como leídos', async () => {
    const a = await mkShop('Aviso A'); const b = await mkShop('Aviso B');
    await setAccess(a.id, '1 day'); await runSweep(pool, SYS);
    expect(await as(b.ctx, shopNotifications)).toHaveLength(0);
    expect((await as(a.ctx, shopNotifications)).every((x) => !x.read)).toBe(true);
    await as(a.ctx, markNotificationsRead);
    expect((await as(a.ctx, shopNotifications)).every((x) => x.read)).toBe(true);
  });
  it('nadie salvo el sistema o el Super Admin puede ejecutar la revisión', async () => {
    const s = await mkShop('Intruso');
    await expect(as({ kind: 'ANON' }, (c) => c.query('SELECT * FROM run_subscription_sweep()'))).rejects.toThrow();
    await expect(as(s.ctx, (c) => c.query('SELECT * FROM run_subscription_sweep()'))).rejects.toThrow();
    await expect(as({ kind: 'CUSTOMER', customerId: '00000000-0000-0000-0000-000000000000' }, (c) => c.query('SELECT * FROM run_subscription_sweep()'))).rejects.toThrow();
    await expect(runSweep(pool, { kind: 'SUPER_ADMIN', userId: admin })).resolves.toBeTruthy();
  });
});

describe('suspensión sin perder datos y reactivación', () => {
  it('al vencer se bloquean los sellos, se conserva todo y al pagar vuelve a funcionar', async () => {
    const s = await mkShop('Café Vencido', planShort);
    const cashier = await as(s.ctx, (c) => S.createCashier(c, s.actor, S.cashierSchema.parse({ name: 'Caja', email: `caja-${n}@x.py`, password: 'CajaSegura-1' })));
    await as(s.ctx, (c) => S.updateProgram(c, s.actor, S.programSchema.parse({ name: 'Club', displayName: 'Café', primaryColor: '#112233', secondaryColor: '#ffeecc', totalStamps: 6, revealRewards: true, minMinutesBetweenStamps: 0 })));
    const cust = await customerRegister(pool, { name: 'Juan', phone: '595981123456', pin: '482916', shopCode: s.qr }, { ip: '1.1.1.1' });
    const cashierCtx: Ctx = { kind: 'STAFF', userId: cashier.id, shopId: s.id, memberRole: 'CASHIER' };
    const act = { userId: cashier.id, shopId: s.id };
    const stamp = (key: string) => as(cashierCtx, (c) => addStamps(c, act, { cardId: cust.card!.cardId, delta: 1, idempotencyKey: key }));
    await stamp('before-expiry'); expect((await q('SELECT stamps_current FROM cards WHERE id = $1', [cust.card!.cardId]))[0].stamps_current).toBe(1);

    await setAccess(s.id, '-1 hour'); await runSweep(pool, SYS);
    await expect(stamp('after-expiry')).rejects.toMatchObject({ code: 'COMERCIO_INACTIVO' });
    // datos intactos y consultables
    expect((await q('SELECT stamps_current FROM cards WHERE id = $1', [cust.card!.cardId]))[0].stamps_current).toBe(1);
    expect(await as(s.ctx, (c) => c.query('SELECT 1 FROM stamp_ledger').then((r: any) => r.rows))).toHaveLength(1);
    expect(await as({ kind: 'CUSTOMER', customerId: cust.customerId }, (c) => c.query('SELECT 1 FROM cards').then((r: any) => r.rows))).toHaveLength(1);

    // pasa la gracia -> vencido; aún se conserva todo
    await setAccess(s.id, '-9 days', 'PENDING_PAYMENT'); await runSweep(pool, SYS);
    expect(await status(s.id)).toBe('EXPIRED');
    await expect(stamp('expired')).rejects.toMatchObject({ code: 'COMERCIO_INACTIVO' });

    // el administrador registra el pago: vuelve a estar activo
    await as(sup, (c) => applyShopOp(c, admin, s.id, shopOpSchema.parse({ op: 'payment', amountPyg: 100000, method: 'Transferencia', months: 1, reactivate: true })));
    expect(await status(s.id)).toBe('ACTIVE');
    await stamp('after-payment');
    expect((await q('SELECT stamps_current FROM cards WHERE id = $1', [cust.card!.cardId]))[0].stamps_current).toBe(2);
    const d = await as(sup, (c) => shopDetail(c, s.id));
    expect(d!.usage).toMatchObject({ clients: 1, cashiers: 1, programs: 1, grace_days: 7 });
  });
  it('una extensión gratuita a un comercio vencido lo devuelve a prueba', async () => {
    const s = await mkShop('Extensión'); await setAccess(s.id, '-9 days', 'EXPIRED');
    await as(sup, (c) => applyShopOp(c, admin, s.id, shopOpSchema.parse({ op: 'extend', days: 10 })));
    expect(await status(s.id)).toBe('TRIAL');
  });
});

describe('limpieza técnica', () => {
  it('borra intentos de login y sesiones viejas, pero nunca sellos, canjes ni auditoría', async () => {
    await q(`INSERT INTO auth_attempts (bucket, created_at) VALUES ('viejo', now() - interval '5 days'), ('nuevo', now())`);
    const auditBefore = (await q('SELECT count(*)::int AS n FROM audit_logs'))[0].n; const ledgerBefore = (await q('SELECT count(*)::int AS n FROM stamp_ledger'))[0].n;
    const r = await runSweep(pool, SYS);
    expect(r.cleaned).toBeGreaterThanOrEqual(1);
    expect((await q(`SELECT bucket FROM auth_attempts WHERE bucket IN ('viejo','nuevo')`)).map((x: any) => x.bucket)).toEqual(['nuevo']);
    expect((await q('SELECT count(*)::int AS n FROM audit_logs'))[0].n).toBeGreaterThanOrEqual(auditBefore);
    expect((await q('SELECT count(*)::int AS n FROM stamp_ledger'))[0].n).toBe(ledgerBefore);
  });
});
