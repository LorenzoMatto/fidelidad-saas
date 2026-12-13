import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { hashSecret } from '@/lib/password';
import { customerLogin, customerRegister, memberships, selectShop, staffLogin, validateSession, revokeSession } from '@/lib/auth-service';
import { normalizePhone } from '@/lib/validation';
import { withContext, type DbPool } from '@/lib/db';

let pool: DbPool; let db: any; let shopCode = 'QR-CAFE-123'; let ids: any = {};
const meta = { ip: '1.2.3.4' };

beforeAll(async () => {
  ({ pool, db } = await setupDb());
  const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
  ids.shop = (await q(`INSERT INTO shops (slug,name,status,access_until) VALUES ('cafe','Café','TRIAL', now()+interval '15 days') RETURNING id`))[0].id;
  ids.shop2 = (await q(`INSERT INTO shops (slug,name,status,access_until) VALUES ('otro','Otro','ACTIVE', now()+interval '15 days') RETURNING id`))[0].id;
  const pw = await hashSecret('Secreto-123');
  ids.admin = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root',$1,'SUPER_ADMIN') RETURNING id`, [pw]))[0].id;
  ids.cashier = (await q(`INSERT INTO users (email,name,password_hash) VALUES ('caja@x.com','Caja',$1) RETURNING id`, [pw]))[0].id;
  ids.multi = (await q(`INSERT INTO users (email,name,password_hash) VALUES ('multi@x.com','Multi',$1) RETURNING id`, [pw]))[0].id;
  await q(`INSERT INTO shop_members (shop_id,user_id,role) VALUES ($1,$2,'CASHIER'),($1,$3,'OWNER'),($4,$3,'CASHIER')`, [ids.shop, ids.cashier, ids.multi, ids.shop2]);
  const prog = (await q(`INSERT INTO programs (shop_id,name,display_name,total_stamps) VALUES ($1,'P','Café',10) RETURNING id`, [ids.shop]))[0].id;
  await q(`INSERT INTO shop_qr (shop_id, code) VALUES ($1,$2)`, [ids.shop, shopCode]);
  ids.prog = prog;
});

describe('autenticación de staff', () => {
  it('rechaza credenciales inválidas con el mismo mensaje exista o no el usuario', async () => {
    const a = await staffLogin(pool, { email: 'caja@x.com', password: 'mala' }, meta).catch((e) => e);
    const b = await staffLogin(pool, { email: 'noexiste@x.com', password: 'mala' }, meta).catch((e) => e);
    expect(a.code).toBe('CREDENCIALES_INVALIDAS');
    expect(b.message).toBe(a.message);
  });
  it('login correcto crea sesión validable y revocable', async () => {
    const r = await staffLogin(pool, { email: 'caja@x.com', password: 'Secreto-123' }, { ip: '9.9.9.9' });
    expect(r.role).toBe('CASHIER');
    const auth = await validateSession(pool, r.sid);
    expect(auth).toMatchObject({ kind: 'CASHIER', shopId: ids.shop, ctx: { kind: 'STAFF', shopId: ids.shop } });
    await revokeSession(pool, r.sid);
    expect(await validateSession(pool, r.sid)).toBeNull();
  });
  it('desactivar el usuario o su membresía corta la sesión de inmediato', async () => {
    const r = await staffLogin(pool, { email: 'caja@x.com', password: 'Secreto-123' }, { ip: '8.8.8.8' });
    await db.query(`UPDATE shop_members SET active = false WHERE user_id = $1`, [ids.cashier]);
    expect(await validateSession(pool, r.sid)).toBeNull();
    await db.query(`UPDATE shop_members SET active = true WHERE user_id = $1`, [ids.cashier]);
    await db.query(`UPDATE users SET active = false WHERE id = $1`, [ids.cashier]);
    expect(await validateSession(pool, r.sid)).toBeNull();
    await db.query(`UPDATE users SET active = true WHERE id = $1`, [ids.cashier]);
  });
  it('bloquea tras 5 intentos fallidos', async () => {
    const m = { ip: '7.7.7.7' };
    for (let i = 0; i < 5; i++) await staffLogin(pool, { email: 'root@x.com', password: 'x' }, m).catch(() => {});
    const e = await staffLogin(pool, { email: 'root@x.com', password: 'Secreto-123' }, m).catch((x) => x);
    expect(e.status).toBe(429);
  });
  it('usuario en varios comercios debe elegir y solo puede elegir los suyos', async () => {
    const r = await staffLogin(pool, { email: 'multi@x.com', password: 'Secreto-123' }, { ip: '6.6.6.6' });
    expect(r.needsShop).toBe(true);
    let auth = (await validateSession(pool, r.sid))!;
    expect(auth.kind).toBe('NO_SHOP');
    expect(await memberships(pool, ids.multi)).toHaveLength(2);
    await selectShop(pool, auth, ids.shop2);
    auth = (await validateSession(pool, r.sid))!;
    expect(auth).toMatchObject({ kind: 'CASHIER', shopId: ids.shop2 });
    await expect(selectShop(pool, auth, '00000000-0000-0000-0000-000000000000')).rejects.toThrow();
  });
});

describe('clientes', () => {
  it('normaliza celulares de Paraguay', () => {
    expect(normalizePhone('0981 123 456')).toBe('595981123456');
    expect(normalizePhone('+595 981 123456')).toBe('595981123456');
    expect(normalizePhone('12345')).toBeNull();
  });
  it('registro con QR del local crea cuenta y tarjeta con 0 sellos', async () => {
    const r = await customerRegister(pool, { name: 'Juan Pérez', phone: '595981123456', pin: '482916', shopCode }, { ip: '5.5.5.5' });
    expect(r.card).toMatchObject({ created: true });
    const cards = await withContext(pool, { kind: 'CUSTOMER', customerId: r.customerId }, async (c) => (await c.query('SELECT stamps_current FROM cards')).rows);
    expect(cards).toEqual([{ stamps_current: 0 }]);
  });
  it('teléfono repetido → conflicto; escanear el QR de nuevo no duplica ni suma sellos', async () => {
    const e = await customerRegister(pool, { name: 'Otro', phone: '595981123456', pin: '482916', shopCode }, { ip: '5.5.5.6' }).catch((x) => x);
    expect(e.code).toBe('TELEFONO_REGISTRADO');
    const l1 = await customerLogin(pool, { phone: '595981123456', pin: '482916', shopCode }, { ip: '5.5.5.5' });
    const l2 = await customerLogin(pool, { phone: '595981123456', pin: '482916', shopCode }, { ip: '5.5.5.5' });
    expect(l1.card?.created).toBe(false);
    expect(l2.card?.cardId).toBe(l1.card?.cardId);
    const n = await db.query('SELECT count(*)::int AS n FROM cards'); const sl = await db.query('SELECT count(*)::int AS n FROM stamp_ledger');
    expect([n.rows[0].n, sl.rows[0].n]).toEqual([1, 0]);
  });
  it('PIN incorrecto → 401 y comercio inexistente → 404', async () => {
    expect((await customerLogin(pool, { phone: '595981123456', pin: '000099' }, { ip: '4.4.4.4' }).catch((e) => e)).status).toBe(401);
    expect((await customerLogin(pool, { phone: '595981123456', pin: '482916', shopCode: 'inexistente' }, { ip: '4.4.4.5' }).catch((e) => e)).status).toBe(404);
  });
  it('no se puede unir a un comercio suspendido', async () => {
    await db.query(`UPDATE shops SET status = 'SUSPENDED' WHERE id = $1`, [ids.shop]);
    const e = await customerRegister(pool, { name: 'Nuevo', phone: '595982555666', pin: '739154', shopCode }, { ip: '3.3.3.3' }).catch((x) => x);
    expect(e.code).toBe('COMERCIO_INACTIVO');
  });
});
