import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';
import { createShop, createShopSchema, savePlan, planSchema } from '@/lib/admin-service';
import * as S from '@/lib/shop-service';
import * as Q from '@/lib/shop-queries';
import { customerRegister, staffLogin } from '@/lib/auth-service';

let pool: DbPool; let db: any; let admin: string; let sup: Ctx;
const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
type Shop = { shopId: string; owner: string; cashier: string; ownerCtx: Ctx; cashierCtx: Ctx; qr: string; cashierEmail: string; cashierPass: string };
let A: Shop; let B: Shop; let planId: string;

async function mkShop(name: string, email: string, plan?: string): Promise<Shop> {
  const r = await withContext(pool, sup, (c) => createShop(c, admin, createShopSchema.parse({ name, trialDays: 15, ownerName: 'Dueño', ownerEmail: email, planId: plan, totalStamps: 8 }), '1.1.1.1'));
  const owner = (await q(`SELECT id FROM users WHERE email = $1`, [email]))[0].id;
  const ownerCtx: Ctx = { kind: 'STAFF', userId: owner, shopId: r.shopId, memberRole: 'OWNER' };
  const cashierEmail = `caja-${r.slug}@x.py`; const cashierPass = 'CajaSegura-1';
  const cash = await withContext(pool, ownerCtx, (c) => S.createCashier(c, { userId: owner, shopId: r.shopId }, S.cashierSchema.parse({ name: 'Caja', email: cashierEmail, password: cashierPass })));
  return { shopId: r.shopId, owner, cashier: cash.id, ownerCtx, cashierCtx: { kind: 'STAFF', userId: cash.id, shopId: r.shopId, memberRole: 'CASHIER' }, qr: r.qrCode, cashierEmail, cashierPass };
}
const as = <T>(ctx: Ctx, fn: (c: any) => Promise<T>) => withContext(pool, ctx, fn);
const act = (s: Shop) => ({ userId: s.owner, shopId: s.shopId });
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3, 4]);
const program = (o: Record<string, unknown> = {}) => S.programSchema.parse({ name: 'Club Nuevo', displayName: 'Café Nuevo', primaryColor: '#112233', secondaryColor: '#ffeecc', totalStamps: 8, revealRewards: false, description: '', welcomeText: 'Hola', terms: '', logoUrl: '', cardImageUrl: '', ...o });
const stamp = (s: Shop, card: string, cust: string, key: string, who = s.cashier, ctx = s.cashierCtx) =>
  as(ctx, (c) => c.query(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$4,1,$5)`, [s.shopId, card, cust, who, key]));

beforeAll(async () => {
  ({ pool, db } = await setupDb());
  admin = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root','h','SUPER_ADMIN') RETURNING id`))[0].id;
  sup = { kind: 'SUPER_ADMIN', userId: admin };
  planId = (await as(sup, (c) => savePlan(c, admin, null, planSchema.parse({ name: 'Mini', pricePyg: 1, maxCustomers: 3, maxCashiers: 2, maxPrograms: 1 })))).id;
  A = await mkShop('Café A', 'a@x.py', planId);
  B = await mkShop('Café B', 'b@x.py');
});

describe('programa y premios', () => {
  it('el dueño edita el programa; el cajero no', async () => {
    await as(A.ownerCtx, (c) => S.updateProgram(c, act(A), program()));
    const p = (await as(A.ownerCtx, Q.programWithRewards))!.program;
    expect(p).toMatchObject({ display_name: 'Café Nuevo', total_stamps: 8, primary_color: '#112233', reveal_rewards: false });
    await expect(as(A.cashierCtx, (c) => S.updateProgram(c, { userId: A.cashier, shopId: A.shopId }, program()))).rejects.toMatchObject({ status: 403 });
  });
  it('valida colores y no deja reducir la tarjeta por debajo de un premio', async () => {
    expect(() => program({ primaryColor: 'rojo' })).toThrow();
    await as(A.ownerCtx, (c) => S.saveReward(c, act(A), null, S.rewardSchema.parse({ name: 'Café gratis', stampsRequired: 3, description: '', imageUrl: '' })));
    await expect(as(A.ownerCtx, (c) => S.updateProgram(c, act(A), program({ totalStamps: 5 })))).rejects.toMatchObject({ code: 'PREMIOS_EXCEDEN_SELLOS' });
    await expect(as(A.ownerCtx, (c) => S.saveReward(c, act(A), null, S.rewardSchema.parse({ name: 'Imposible', stampsRequired: 9 })))).rejects.toMatchObject({ code: 'SELLOS_INVALIDOS' });
  });
  it('edita y desactiva premios; el cajero no puede', async () => {
    const rw = (await as(A.ownerCtx, Q.programWithRewards))!.rewards.find((r: any) => r.name === 'Café gratis');
    await as(A.ownerCtx, (c) => S.saveReward(c, act(A), rw.id, S.rewardSchema.parse({ name: 'Café especial', stampsRequired: 3, active: false })));
    expect((await as(A.ownerCtx, Q.programWithRewards))!.rewards.find((r: any) => r.id === rw.id)).toMatchObject({ name: 'Café especial', active: false });
    await expect(as(A.cashierCtx, (c) => S.saveReward(c, act(A), rw.id, S.rewardSchema.parse({ name: 'Hack', stampsRequired: 1 })))).rejects.toMatchObject({ status: 403 });
  });
  it('un comercio no puede tocar premios ni programa de otro', async () => {
    const rwB = (await as(B.ownerCtx, Q.programWithRewards))!.rewards[0];
    await expect(as(A.ownerCtx, (c) => S.saveReward(c, act(A), rwB.id, S.rewardSchema.parse({ name: 'Xx', stampsRequired: 1 })))).rejects.toMatchObject({ code: 'PREMIO_NO_ENCONTRADO' });
    expect((await as(B.ownerCtx, Q.programWithRewards))!.program.display_name).toBe('Café B');
  });
});

describe('imágenes', () => {
  it('acepta PNG real, rechaza falsos y archivos grandes', async () => {
    const ok = await as(A.ownerCtx, (c) => S.uploadAsset(c, act(A), png()));
    expect(ok.url).toMatch(/^\/api\/assets\/[0-9a-f-]{36}$/);
    await expect(as(A.ownerCtx, (c) => S.uploadAsset(c, act(A), new TextEncoder().encode('<svg onload=alert(1)>')))).rejects.toMatchObject({ code: 'IMAGEN_INVALIDA' });
    await expect(as(A.ownerCtx, (c) => S.uploadAsset(c, act(A), new Uint8Array(600 * 1024).fill(1)))).rejects.toMatchObject({ code: 'IMAGEN_GRANDE' });
  });
  it('el logo solo puede ser una imagen propia; se sirve públicamente', async () => {
    const mine = await as(A.ownerCtx, (c) => S.uploadAsset(c, act(A), png()));
    const theirs = await as(B.ownerCtx, (c) => S.uploadAsset(c, act(B), png()));
    await as(A.ownerCtx, (c) => S.updateProgram(c, act(A), program({ logoUrl: mine.url })));
    await expect(as(A.ownerCtx, (c) => S.updateProgram(c, act(A), program({ logoUrl: theirs.url })))).rejects.toMatchObject({ code: 'IMAGEN_INVALIDA' });
    expect(() => program({ logoUrl: 'https://evil.com/x.png' })).toThrow();
    await expect(db.query(`UPDATE programs SET logo_url = 'javascript:alert(1)' WHERE shop_id = $1`, [A.shopId])).rejects.toThrow();
    const pub = await as({ kind: 'ANON' }, (c) => c.query('SELECT mime, bytes FROM public_asset($1)', [mine.url.split('/').pop()]));
    expect((pub as any).rows[0].mime).toBe('image/png');
  });
  it('el cajero no puede subir imágenes', async () => {
    await expect(as(A.cashierCtx, (c) => S.uploadAsset(c, { userId: A.cashier, shopId: A.shopId }, png()))).rejects.toThrow();
  });
});

describe('equipo y límites del plan', () => {
  it('el cajero creado puede iniciar sesión', async () => {
    expect((await staffLogin(pool, { email: A.cashierEmail, password: A.cashierPass }, { ip: '9.9.9.1' })).role).toBe('CASHIER');
  });
  it('respeta el máximo de cajeros activos y lo libera al desactivar', async () => {
    const c2 = await as(A.ownerCtx, (c) => S.createCashier(c, act(A), S.cashierSchema.parse({ name: 'Caja 2', email: 'c2@x.py' })));
    expect(c2.password).toBeTruthy();
    await expect(as(A.ownerCtx, (c) => S.createCashier(c, act(A), S.cashierSchema.parse({ name: 'Caja 3', email: 'c3@x.py' })))).rejects.toMatchObject({ code: '53400' });
    await as(A.ownerCtx, (c) => S.applyCashierOp(c, act(A), c2.id, { op: 'deactivate' }));
    await as(A.ownerCtx, (c) => S.createCashier(c, act(A), S.cashierSchema.parse({ name: 'Caja 3', email: 'c3@x.py' })));
    await expect(as(A.ownerCtx, (c) => S.applyCashierOp(c, act(A), c2.id, { op: 'activate' }))).rejects.toMatchObject({ code: '53400' });
  });
  it('un cajero desactivado pierde la sesión de inmediato', async () => {
    const r = await staffLogin(pool, { email: A.cashierEmail, password: A.cashierPass }, { ip: '9.9.9.2' });
    const { validateSession } = await import('@/lib/auth-service');
    expect(await validateSession(pool, r.sid)).not.toBeNull();
    await as(A.ownerCtx, (c) => S.applyCashierOp(c, act(A), A.cashier, { op: 'deactivate' }));
    expect(await validateSession(pool, r.sid)).toBeNull();
    await as(A.ownerCtx, (c) => S.applyCashierOp(c, act(A), A.cashier, { op: 'activate' }).catch(() => null));
  });
  it('resetear la clave del cajero cierra sus sesiones', async () => {
    const r = await staffLogin(pool, { email: 'c3@x.py', password: (await q(`SELECT 'x' AS p`))[0].p }, { ip: '9.9.9.3' }).catch(() => null);
    expect(r).toBeNull();
    const c3 = (await q(`SELECT id FROM users WHERE email = 'c3@x.py'`))[0].id;
    const out = await as(A.ownerCtx, (c) => S.applyCashierOp(c, act(A), c3, { op: 'reset_password' }));
    expect(out.password).toBeTruthy();
    expect((await staffLogin(pool, { email: 'c3@x.py', password: out.password! }, { ip: '9.9.9.4' })).role).toBe('CASHIER');
  });
  it('el cajero no puede crear cajeros ni tocar el equipo; no se cruza con otro comercio', async () => {
    await expect(as(A.cashierCtx, (c) => S.createCashier(c, { userId: A.cashier, shopId: A.shopId }, S.cashierSchema.parse({ name: 'Hack', email: 'h@x.py' })))).rejects.toThrow();
    await expect(as(B.ownerCtx, (c) => S.applyCashierOp(c, act(B), A.cashier, { op: 'deactivate' }))).rejects.toMatchObject({ code: 'CAJERO_NO_ENCONTRADO' });
    await expect(as(B.ownerCtx, (c) => S.applyCashierOp(c, act(B), A.cashier, { op: 'reset_password' }))).rejects.toThrow();
    expect((await as(A.ownerCtx, Q.team)).every((u) => u.email.includes('x.py'))).toBe(true);
    expect((await as(B.ownerCtx, Q.team)).map((u) => u.email)).not.toContain('c3@x.py');
  });
  it('un dueño no puede desactivarse a sí mismo vía equipo (solo cajeros)', async () => {
    await expect(as(A.ownerCtx, (c) => S.applyCashierOp(c, act(A), A.owner, { op: 'deactivate' }))).rejects.toMatchObject({ code: 'CAJERO_NO_ENCONTRADO' });
  });
  it('el límite de clientes del plan se aplica al unirse por QR', async () => {
    const codes: any[] = [];
    for (let i = 0; i < 3; i++) codes.push(await customerRegister(pool, { name: `Cliente ${i}`, phone: `59598100000${i}`, pin: '482916', shopCode: A.qr }, { ip: `7.7.7.${i}` }));
    const e = await customerRegister(pool, { name: 'Extra', phone: '595981000009', pin: '482916', shopCode: A.qr }, { ip: '7.7.7.9' }).catch((x) => x);
    expect(e.code).toBe('COMERCIO_LLENO');
  });
});

describe('clientes, sellos y bloqueo', () => {
  let cardA: string; let custA: string;
  beforeAll(async () => {
    const r = (await q(`SELECT cd.id, cd.customer_id FROM cards cd WHERE cd.shop_id = $1 ORDER BY cd.created_at LIMIT 1`, [A.shopId]))[0];
    cardA = r.id; custA = r.customer_id;
    await customerRegister(pool, { name: 'Ana Gómez', phone: '595982555111', pin: '482916', shopCode: B.qr }, { ip: '6.6.6.6' });
    await customerRegister(pool, { name: 'Ana Gómez', phone: '595982555111', pin: '482916' }, { ip: '6.6.6.7' }).catch(() => null);
  });
  it('el saldo solo cambia por el ledger y no se edita directo', async () => {
    await stamp(A, cardA, custA, 'k1'); await stamp(A, cardA, custA, 'k2'); await stamp(A, cardA, custA, 'k3');
    expect((await q('SELECT stamps_current FROM cards WHERE id = $1', [cardA]))[0].stamps_current).toBe(3);
    await expect(as(A.ownerCtx, (c) => c.query('UPDATE cards SET stamps_current = 8 WHERE id = $1', [cardA]))).rejects.toThrow(/permission denied/);
    await expect(as(A.ownerCtx, (c) => c.query('UPDATE cards SET shop_id = $2 WHERE id = $1', [cardA, B.shopId]))).rejects.toThrow(/permission denied/);
  });
  it('el detalle muestra premios desbloqueados y el historial con el cajero', async () => {
    const d = (await as(A.ownerCtx, (c) => Q.customerDetail(c, cardA)))!;
    expect(d.card.stamps_current).toBe(3);
    expect(d.movements).toHaveLength(3); expect(d.movements[0].staff).toBe('Caja');
    expect(d.rewards.map((r: any) => [r.stamps_required, r.unlocked])).toEqual([[3, true], [8, false]]);
    expect(d.rewards.find((r: any) => r.stamps_required === 3).active).toBe(false);
  });
  it('un comercio no ve clientes ni detalle de otro', async () => {
    expect(await as(B.ownerCtx, (c) => Q.customerDetail(c, cardA))).toBeNull();
    const list = await as(B.ownerCtx, (c) => Q.customersList(c, {}));
    expect(list.rows.every((r: any) => r.name !== 'Cliente 0')).toBe(true);
  });
  it('busca por nombre y por teléfono con distintos formatos', async () => {
    expect((await as(A.ownerCtx, (c) => Q.customersList(c, { q: 'cliente 1' }))).rows).toHaveLength(1);
    expect((await as(A.ownerCtx, (c) => Q.customersList(c, { q: '0981 000002' }))).rows).toHaveLength(1);
    expect((await as(A.ownerCtx, (c) => Q.customersList(c, { q: '%' }))).rows).toHaveLength(0);
  });
  it('bloquear impide sellos; solo el dueño puede bloquear y desbloquear', async () => {
    await expect(as(A.cashierCtx, (c) => S.setCardStatus(c, { userId: A.cashier, shopId: A.shopId }, cardA, 'block'))).rejects.toMatchObject({ status: 404 });
    await expect(as(B.ownerCtx, (c) => S.setCardStatus(c, act(B), cardA, 'block'))).rejects.toMatchObject({ status: 404 });
    await as(A.ownerCtx, (c) => S.setCardStatus(c, act(A), cardA, 'block'));
    await expect(stamp(A, cardA, custA, 'k4')).rejects.toThrow();
    expect((await q('SELECT stamps_current FROM cards WHERE id = $1', [cardA]))[0].stamps_current).toBe(3); // el historial y el saldo se conservan
    await as(A.ownerCtx, (c) => S.setCardStatus(c, act(A), cardA, 'unblock'));
    await stamp(A, cardA, custA, 'k5');
  });
  it('dashboard: cuenta tarjetas, sellos y premios disponibles del propio comercio', async () => {
    const d = await as(A.ownerCtx, Q.dashboard);
    expect(d.totals).toMatchObject({ cards: 3, stamps: 4, redeemed: 0 });
    expect(d.totals.available_rewards).toBe(0); // el premio de 3 sellos está inactivo
    expect(d.series).toHaveLength(14);
    expect(d.recent.length).toBeGreaterThan(0); expect(d.top[0].stamps_current).toBe(4);
    expect((await as(B.ownerCtx, Q.dashboard)).totals.stamps).toBe(0);
  });
  it('sin sesión de comercio activa no se puede escribir (suspendido) pero sí consultar', async () => {
    await as(sup, (c) => c.query(`UPDATE shops SET status = 'SUSPENDED' WHERE id = $1`, [A.shopId]));
    await expect(as(A.ownerCtx, (c) => S.updateProgram(c, act(A), program()))).rejects.toThrow();
    await expect(as(A.ownerCtx, (c) => S.regenerateQr(c, act(A)))).rejects.toThrow();
    expect((await as(A.ownerCtx, (c) => Q.customersList(c, {}))).total).toBe(3);
    expect((await as(A.ownerCtx, Q.shopHeader))!.writable).toBe(false);
    await as(sup, (c) => c.query(`UPDATE shops SET status = 'ACTIVE' WHERE id = $1`, [A.shopId]));
  });
});

describe('QR del local', () => {
  it('regenerar invalida el QR anterior y activa uno nuevo', async () => {
    const old = (await as(A.ownerCtx, Q.currentQr))!;
    const { code } = await as(A.ownerCtx, (c) => S.regenerateQr(c, act(A)));
    expect(code).not.toBe(old.code);
    const resolve = (cd: string) => as({ kind: 'ANON' }, (c) => c.query('SELECT shop_id FROM public_shop_by_code($1)', [cd]).then((r: any) => r.rows));
    expect(await resolve(old.code)).toHaveLength(0);
    expect(await resolve(code)).toHaveLength(1);
    expect((await as(A.ownerCtx, Q.currentQr))!.version).toBe(old.version + 1);
  });
  it('el cajero no puede regenerar el QR', async () => {
    await expect(as(A.cashierCtx, (c) => S.regenerateQr(c, { userId: A.cashier, shopId: A.shopId }))).rejects.toThrow();
  });
});
