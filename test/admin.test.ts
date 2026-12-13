import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';
import { applyShopOp, createShop, createShopSchema, savePlan, planSchema, shopOpSchema } from '@/lib/admin-service';
import { dashboard, listShops, shopDetail, listAudit } from '@/lib/admin-queries';
import { staffLogin } from '@/lib/auth-service';

let pool: DbPool; let db: any; let adminId: string; let planId: string; let sup: Ctx;
const run = <T>(fn: (c: any) => Promise<T>, ctx: Ctx = sup) => withContext(pool, ctx, fn);
const mk = (o: Record<string, unknown> = {}) => createShopSchema.parse({ name: 'Café Oviedo', trialDays: 15, ownerName: 'Dueño', ownerEmail: 'dueno@cafe.py', ...o });
const op = (o: unknown) => shopOpSchema.parse(o);
const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
const stamp = (ctx: Ctx, shop: string, card: string, cust: string, staff: string, key: string) =>
  withContext(pool, ctx, (c) => c.query(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$4,1,$5)`, [shop, card, cust, staff, key]));

beforeAll(async () => {
  ({ pool, db } = await setupDb());
  adminId = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root','h','SUPER_ADMIN') RETURNING id`))[0].id;
  sup = { kind: 'SUPER_ADMIN', userId: adminId };
  planId = (await run((c) => savePlan(c, adminId, null, planSchema.parse({ name: 'Básico', pricePyg: 100000, maxCashiers: 2 }))) as any).id;
});

describe('alta de comercios', () => {
  let shopId = ''; let ownerPass: string | null = null;
  it('crea comercio con prueba de 15 días, dueño, programa, premio y QR', async () => {
    const r = await run((c) => createShop(c, adminId, mk({ planId })));
    shopId = r.shopId; ownerPass = r.ownerPassword;
    expect(r.slug).toBe('cafe-oviedo'); expect(r.qrCode.length).toBeGreaterThan(8); expect(ownerPass).toBeTruthy();
    const d = (await run((c) => shopDetail(c, shopId)))!;
    expect(d.shop.status).toBe('TRIAL');
    expect(d.members).toMatchObject([{ email: 'dueno@cafe.py', role: 'OWNER' }]);
    expect(d.programs).toHaveLength(1); expect(d.rewards).toHaveLength(1); expect(d.subscriptions[0].kind).toBe('TRIAL');
    const days = (new Date(d.shop.access_until).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(14.9); expect(days).toBeLessThan(15.1);
  });
  it('el dueño creado puede iniciar sesión con la contraseña generada', async () => {
    const r = await staffLogin(pool, { email: 'dueno@cafe.py', password: ownerPass! }, { ip: '1.1.1.1' });
    expect(r.role).toBe('OWNER');
  });
  it('rechaza slug o email repetidos con 409 y no deja datos a medias', async () => {
    const a = await run((c) => createShop(c, adminId, mk({ ownerEmail: 'otro@cafe.py' }))).catch((e) => e);
    expect(a.code).toBe('SLUG_EN_USO');
    const b = await run((c) => createShop(c, adminId, mk({ name: 'Otro', ownerEmail: 'DUENO@cafe.py' }))).catch((e) => e);
    expect(b.code).toBe('EMAIL_EN_USO');
    expect(await q(`SELECT 1 FROM shops WHERE slug = 'otro'`)).toHaveLength(0);
  });
  it('nadie salvo el Super Admin puede crear usuarios ni editar planes', async () => {
    const owner = (await q(`SELECT id FROM users WHERE email = 'dueno@cafe.py'`))[0].id;
    const ownerCtx: Ctx = { kind: 'STAFF', userId: owner, shopId, memberRole: 'OWNER' };
    await expect(run((c) => c.query(`SELECT admin_create_user('x@y.com','X','h')`), ownerCtx)).rejects.toThrow();
    await expect(run((c) => c.query(`SELECT admin_set_password($1,'h')`, [owner]), ownerCtx)).rejects.toThrow();
    expect(await run((c) => c.query(`UPDATE plans SET price_pyg = 1 RETURNING id`), ownerCtx).then((r: any) => r.rows)).toHaveLength(0);
    await expect(run((c) => c.query(`INSERT INTO plans (name) VALUES ('hack')`), ownerCtx)).rejects.toThrow();
    await expect(run((c) => c.query(`UPDATE shops SET status='ACTIVE'`), ownerCtx).then((r: any) => r.rowCount)).resolves.toBe(0);
  });
  it('permite resetear la contraseña del dueño y cierra sus sesiones', async () => {
    const login = await staffLogin(pool, { email: 'dueno@cafe.py', password: ownerPass! }, { ip: '2.2.2.2' });
    const owner = (await q(`SELECT id FROM users WHERE email = 'dueno@cafe.py'`))[0].id;
    const r: any = await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'reset_owner_password', userId: owner })));
    expect(r.password).toBeTruthy();
    expect(await q(`SELECT 1 FROM sessions WHERE id = $1 AND revoked_at IS NOT NULL`, [login.sid])).toHaveLength(1);
    await expect(staffLogin(pool, { email: 'dueno@cafe.py', password: ownerPass! }, { ip: '3.3.3.3' })).rejects.toThrow();
    await staffLogin(pool, { email: 'dueno@cafe.py', password: r.password }, { ip: '3.3.3.4' });
  });
});

describe('suscripción y suspensión', () => {
  let shopId = ''; let owner = ''; let card = ''; let cust = '';
  beforeAll(async () => {
    shopId = (await run((c) => createShop(c, adminId, mk({ name: 'Panadería Sur', ownerEmail: 'sur@x.py', trialDays: 15 })))).shopId;
    owner = (await q(`SELECT id FROM users WHERE email = 'sur@x.py'`))[0].id;
    const prog = (await q(`SELECT id FROM programs WHERE shop_id = $1`, [shopId]))[0].id;
    cust = (await q(`INSERT INTO customers (name,phone,pin_hash) VALUES ('Juan','595981123456','h') RETURNING id`))[0].id;
    card = (await q(`INSERT INTO cards (shop_id,program_id,customer_id,public_code) VALUES ($1,$2,$3,'cx') RETURNING id`, [shopId, prog, cust]))[0].id;
  });
  const ownerCtx = (): Ctx => ({ kind: 'STAFF', userId: owner, shopId, memberRole: 'OWNER' });

  it('la prueba vencida se muestra como pendiente de pago y bloquea sellos', async () => {
    await q(`UPDATE shops SET access_until = now() - interval '1 day' WHERE id = $1`, [shopId]);
    expect((await run((c) => shopDetail(c, shopId)))!.shop.status).toBe('PENDING_PAYMENT');
    const dash = await run(dashboard);
    expect(dash.counts.PENDING_PAYMENT).toBeGreaterThanOrEqual(1);
    await expect(stamp(ownerCtx(), shopId, card, cust, owner, 'a1')).rejects.toThrow();
  });
  it('no se puede reactivar con acceso vencido; extender lo permite', async () => {
    const e = await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'reactivate', as: 'TRIAL' }))).catch((x) => x);
    expect(e.code).toBe('ACCESO_VENCIDO');
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'extend', days: 10 })));
    const d = (await run((c) => shopDetail(c, shopId)))!;
    expect(d.shop.status).toBe('TRIAL');
    expect(d.subscriptions.some((x: any) => x.kind === 'EXTENSION')).toBe(true);
    await stamp(ownerCtx(), shopId, card, cust, owner, 'a2'); // vuelve a poder entregar sellos
  });
  it('suspender impide sellos pero no borra información ni historial', async () => {
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'status', status: 'SUSPENDED', reason: 'Falta de pago' })));
    await expect(stamp(ownerCtx(), shopId, card, cust, owner, 'a3')).rejects.toThrow();
    expect(await withContext(pool, ownerCtx(), async (c) => (await c.query('SELECT 1 FROM stamp_ledger')).rows)).toHaveLength(1);
    expect(await withContext(pool, ownerCtx(), async (c) => (await c.query('SELECT 1 FROM cards')).rows)).toHaveLength(1);
    // extender no reactiva a un comercio suspendido
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'extend', days: 5 })));
    expect((await run((c) => shopDetail(c, shopId)))!.shop.raw_status).toBe('SUSPENDED');
  });
  it('registrar pago activa, suma meses desde el vencimiento y queda en el historial', async () => {
    const before = new Date((await run((c) => shopDetail(c, shopId)))!.shop.access_until).getTime();
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'payment', amountPyg: 150000, method: 'Transferencia', months: 1, planId, reactivate: true })));
    const d = (await run((c) => shopDetail(c, shopId)))!;
    expect(d.shop.status).toBe('ACTIVE'); expect(d.shop.plan_name).toBe('Básico');
    expect(new Date(d.shop.access_until).getTime()).toBeGreaterThan(before + 27 * 86400000);
    expect(d.payments[0]).toMatchObject({ amount_pyg: 150000, method: 'Transferencia' });
    await stamp(ownerCtx(), shopId, card, cust, owner, 'a4');
  });
  it('un pago a un comercio suspendido puede dejarlo suspendido si no se pide reactivar', async () => {
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'status', status: 'SUSPENDED' })));
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'payment', amountPyg: 1, method: 'Efectivo', months: 1, reactivate: false })));
    expect((await run((c) => shopDetail(c, shopId)))!.shop.raw_status).toBe('SUSPENDED');
    await run((c) => applyShopOp(c, adminId, shopId, op({ op: 'reactivate', as: 'ACTIVE' })));
    expect((await run((c) => shopDetail(c, shopId)))!.shop.status).toBe('ACTIVE');
  });
  it('todo cambio queda en auditoría con antes y después', async () => {
    const a = await run((c) => listAudit(c, { shopId, action: 'SHOP_STATUS_CHANGED' }));
    expect(a.total).toBeGreaterThanOrEqual(2);
    expect(a.rows[0].before).toHaveProperty('status');
    expect(a.rows[0].actor_type).toBe('SUPER_ADMIN');
  });
});

describe('listados y dashboard', () => {
  it('busca y filtra comercios; el dashboard suma clientes y sellos', async () => {
    expect((await run((c) => listShops(c, { q: 'panad' }))).rows).toHaveLength(1);
    expect((await run((c) => listShops(c, { q: '%' }))).rows).toHaveLength(0); // el % se escapa
    expect((await run((c) => listShops(c, { status: 'ACTIVE' }))).rows.every((r: any) => r.status === 'ACTIVE')).toBe(true);
    const d = await run(dashboard);
    expect(d.totals.shops).toBe(2); expect(d.totals.customers).toBe(1); expect(d.series).toHaveLength(14);
    expect(d.series.reduce((a: number, b: any) => a + b.stamps, 0)).toBe(d.totals.stamps);
  });
});
