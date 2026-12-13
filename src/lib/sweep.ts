import { withContext, type Client, type Ctx, type DbPool } from './db';

export type SweepResult = { expired: number; lapsed: number; warned: number; cleaned: number };

/** Vencimientos automáticos: prueba/suscripción vencida → pendiente de pago → (fin de gracia) vencido. Además avisos y limpieza. */
export async function runSweep(pool: DbPool, ctx: Extract<Ctx, { kind: 'SYSTEM' | 'SUPER_ADMIN' }>): Promise<SweepResult> {
  return withContext(pool, ctx, async (c) => (await c.query<SweepResult>('SELECT * FROM run_subscription_sweep()')).rows[0]);
}

export const shopNotifications = (c: Client) => c.query<{ id: string; type: string; body: string; read: boolean; created_at: string }>(
  `SELECT id, type, body, read, created_at FROM notifications WHERE shop_id = app_shop_id() AND customer_id IS NULL ORDER BY created_at DESC LIMIT 8`).then((r) => r.rows);
export const markNotificationsRead = (c: Client) => c.query(`UPDATE notifications SET read = true WHERE read = false AND customer_id IS NULL`);
