import { HttpError } from './errors';
import { withContext, type DbPool } from './db';

const WINDOW_MIN = 15;

export async function assertNotLimited(pool: DbPool, buckets: { bucket: string; max: number }[]) {
  await withContext(pool, { kind: 'ANON' }, async (c) => {
    for (const { bucket, max } of buckets) {
      const r = await c.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM auth_attempts WHERE bucket = $1 AND created_at > now() - ($2 || ' minutes')::interval`,
        [bucket, WINDOW_MIN],
      );
      if (Number(r.rows[0].n) >= max) {
        throw new HttpError(429, 'DEMASIADOS_INTENTOS', `Demasiados intentos. Probá de nuevo en ${WINDOW_MIN} minutos.`);
      }
    }
  });
}
export async function recordFailure(pool: DbPool, buckets: string[]) {
  await withContext(pool, { kind: 'ANON' }, async (c) => {
    for (const b of buckets) await c.query('INSERT INTO auth_attempts (bucket) VALUES ($1)', [b]);
  });
}
export async function clearFailures(pool: DbPool, buckets: string[]) {
  await withContext(pool, { kind: 'ANON' }, async (c) => {
    for (const b of buckets) await c.query('DELETE FROM auth_attempts WHERE bucket = $1', [b]);
  });
}
