import { Pool } from 'pg';

export interface Client {
  query<T = any>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
}
export interface DbPool {
  connect(): Promise<Client & { release(): void }>;
}

export type Ctx =
  | { kind: 'ANON' }
  | { kind: 'SYSTEM' }
  | { kind: 'SUPER_ADMIN'; userId: string }
  | { kind: 'STAFF'; userId: string; shopId: string; memberRole: 'OWNER' | 'CASHIER' }
  | { kind: 'CUSTOMER'; customerId: string };

const globalForPool = globalThis as unknown as { __pool?: Pool };

export function getPool(): DbPool {
  if (!globalForPool.__pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('Falta DATABASE_URL');
    globalForPool.__pool = new Pool({ connectionString: url, max: 10 });
  }
  return globalForPool.__pool as unknown as DbPool;
}

function appRole(): string {
  const r = process.env.DB_APP_ROLE ?? 'app_user';
  if (!/^[a-z_][a-z0-9_]*$/.test(r)) throw new Error('DB_APP_ROLE inválido');
  return r;
}

/**
 * Ejecuta fn dentro de UNA transacción con el contexto de la petición fijado en la base.
 * Las políticas RLS leen ese contexto: aunque el código olvide un WHERE shop_id, la base filtra.
 */
export async function withContext<T>(pool: DbPool, ctx: Ctx, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SET LOCAL ROLE ${appRole()}`);
    const s = settingsFor(ctx);
    await c.query(
      `SELECT set_config('app.role',$1,true), set_config('app.user_id',$2,true), set_config('app.shop_id',$3,true),
              set_config('app.customer_id',$4,true), set_config('app.member_role',$5,true)`,
      [s.role, s.userId, s.shopId, s.customerId, s.memberRole],
    );
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

function settingsFor(ctx: Ctx) {
  const empty = { role: ctx.kind, userId: '', shopId: '', customerId: '', memberRole: '' };
  switch (ctx.kind) {
    case 'SUPER_ADMIN': return { ...empty, userId: ctx.userId };
    case 'STAFF': return { ...empty, userId: ctx.userId, shopId: ctx.shopId, memberRole: ctx.memberRole };
    case 'CUSTOMER': return { ...empty, customerId: ctx.customerId };
    default: return empty;
  }
}
