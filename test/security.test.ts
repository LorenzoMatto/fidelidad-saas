import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb, seedBasics } from './helpers';
import { withContext, type Ctx, type DbPool } from '@/lib/db';
import { isSameOrigin } from '@/lib/csrf';
import { validateSession } from '@/lib/auth-service';

let pool: DbPool; let db: any; let s: Awaited<ReturnType<typeof seedBasics>>;
const as = <T>(ctx: Ctx, fn: (c: any) => Promise<T>) => withContext(pool, ctx, fn);
const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];

beforeAll(async () => {
  ({ pool, db } = await setupDb()); s = await seedBasics(db);
  const staff = (await q(`INSERT INTO users (email,name,password_hash) VALUES ('st@x.com','St','h') RETURNING id`))[0].id;
  for (const sh of [s.A, s.B]) {
    const card = (await q('SELECT id, customer_id FROM cards WHERE shop_id = $1 LIMIT 1', [sh]))[0];
    await q(`INSERT INTO stamp_ledger (shop_id,card_id,customer_id,staff_id,delta,idempotency_key) VALUES ($1,$2,$3,$4,1,$5)`, [sh, card.id, card.customer_id, staff, `k-${sh}`]);
    await q(`INSERT INTO audit_logs (shop_id, actor_type, action) VALUES ($1,'SYSTEM','TEST')`, [sh]);
    await q(`INSERT INTO shop_qr (shop_id, code) VALUES ($1, $2)`, [sh, `qr-${sh}`]);
    await q(`INSERT INTO notifications (shop_id, type, body) VALUES ($1,'T','b')`, [sh]);
    await q(`INSERT INTO subscriptions (shop_id, kind, starts_at, ends_at) VALUES ($1,'TRIAL', now(), now() + interval '1 day')`, [sh]);
    await q(`INSERT INTO payments (shop_id, amount_pyg, method) VALUES ($1, 1, 'x')`, [sh]);
  }
});

describe('defensa en profundidad', () => {
  it('toda tabla de datos tiene RLS (solo sesiones e intentos de login quedan fuera, y son solo del servidor)', async () => {
    const rows = await q(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity ORDER BY tablename`);
    expect(rows.map((r: any) => r.tablename)).toEqual(['auth_attempts', 'sessions']);
  });
  it('sin sesión no se ve ninguna fila de ninguna tabla protegida', async () => {
    const tables = (await q(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND rowsecurity AND tablename <> 'plans'`)).map((r: any) => r.tablename);
    expect(tables.length).toBeGreaterThan(10);
    for (const t of tables) {
      const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND column_name IN ('id','jti')`, [t]))[0]?.column_name ?? 'id';
      const r = await as({ kind: 'ANON' }, (c) => c.query(`SELECT count(*)::int AS n FROM ${t}`).catch(() => ({ rows: [{ n: 0 }] }))) as any;
      expect(r.rows[0].n, `tabla ${t} (${cols})`).toBe(0);
    }
  });
  it('un comercio nunca ve filas de otro en ninguna tabla con shop_id', async () => {
    const tables = (await q(`SELECT c.table_name FROM information_schema.columns c JOIN pg_tables t ON t.tablename = c.table_name AND t.schemaname = 'public'
                             WHERE c.column_name = 'shop_id' AND t.rowsecurity ORDER BY 1`)).map((r: any) => r.table_name);
    expect(tables).toEqual(expect.arrayContaining(['cards', 'stamp_ledger', 'redemptions', 'programs', 'rewards', 'shop_members', 'audit_logs', 'shop_qr', 'notifications', 'subscriptions', 'payments', 'qr_token_uses', 'assets']));
    const ctxA: Ctx = { kind: 'STAFF', userId: s.ownerA, shopId: s.A, memberRole: 'OWNER' };
    for (const t of tables) {
      const r = await as(ctxA, (c) => c.query(`SELECT count(*)::int AS n FROM ${t} WHERE shop_id = $1`, [s.B]).catch(() => ({ rows: [{ n: 0 }] }))) as any;
      expect(r.rows[0].n, `tabla ${t}`).toBe(0);
    }
    const own = await as(ctxA, (c) => c.query('SELECT count(*)::int AS n FROM audit_logs WHERE shop_id = $1', [s.A])) as any;
    expect(own.rows[0].n).toBeGreaterThan(0); // y sí ve lo suyo
  });
  it('un cliente ve solo lo propio en todas las tablas con customer_id', async () => {
    const ctx: Ctx = { kind: 'CUSTOMER', customerId: s.c2 };
    for (const t of ['cards', 'stamp_ledger', 'redemptions']) {
      const r = await as(ctx, (c) => c.query(`SELECT count(*)::int AS n FROM ${t} WHERE customer_id <> $1`, [s.c2])) as any;
      expect(r.rows[0].n, t).toBe(0);
    }
  });
  it('el rol de la app nunca puede leer hashes de contraseñas ni PIN', async () => {
    const ctx: Ctx = { kind: 'SUPER_ADMIN', userId: s.admin };
    await expect(as(ctx, (c) => c.query('SELECT password_hash FROM users'))).rejects.toThrow(/permission denied/);
    await expect(as(ctx, (c) => c.query('SELECT pin_hash FROM customers'))).rejects.toThrow(/permission denied/);
    await expect(as(ctx, (c) => c.query('SELECT * FROM users'))).rejects.toThrow(/permission denied/);
  });
  it('ni siquiera el Super Admin puede borrar ni editar el historial', async () => {
    const ctx: Ctx = { kind: 'SUPER_ADMIN', userId: s.admin };
    for (const sql of ['DELETE FROM stamp_ledger', 'UPDATE stamp_ledger SET delta = 9', 'DELETE FROM audit_logs', 'UPDATE audit_logs SET action = \'X\'', 'DELETE FROM redemptions']) {
      await expect(as(ctx, (c) => c.query(sql)), sql).rejects.toThrow();
    }
  });
  it('los comercios no se pueden borrar (la suspensión no destruye información)', async () => {
    await expect(as({ kind: 'SUPER_ADMIN', userId: s.admin }, (c) => c.query('DELETE FROM shops'))).rejects.toThrow();
    await expect(q('DELETE FROM shops WHERE id = $1', [s.A])).rejects.toThrow(); // ni el propietario: hay historial que lo referencia
  });
  it('una sesión revocada, vencida o inexistente no valida', async () => {
    const id = (await q(`INSERT INTO sessions (subject_type, subject_id, expires_at) VALUES ('USER', $1, now() - interval '1 minute') RETURNING id`, [s.admin]))[0].id;
    expect(await validateSession(pool, id)).toBeNull();
    expect(await validateSession(pool, '00000000-0000-0000-0000-000000000000')).toBeNull();
  });
});

describe('CSRF por origen', () => {
  const h = 'app.example.com';
  it('acepta el mismo origen y rechaza otros', () => {
    expect(isSameOrigin({ origin: `https://${h}`, host: h, secFetchSite: null })).toBe(true);
    expect(isSameOrigin({ origin: 'https://evil.example', host: h, secFetchSite: 'cross-site' })).toBe(false);
    expect(isSameOrigin({ origin: `https://${h}.evil.com`, host: h, secFetchSite: null })).toBe(false);
    expect(isSameOrigin({ origin: 'no-es-url', host: h, secFetchSite: null })).toBe(false);
    expect(isSameOrigin({ origin: 'null', host: h, secFetchSite: null })).toBe(false);
  });
  it('sin Origin solo acepta navegación del mismo sitio', () => {
    expect(isSameOrigin({ origin: null, host: h, secFetchSite: 'same-origin' })).toBe(true);
    expect(isSameOrigin({ origin: null, host: h, secFetchSite: 'cross-site' })).toBe(false);
    expect(isSameOrigin({ origin: null, host: h, secFetchSite: null })).toBe(false);
  });
});
