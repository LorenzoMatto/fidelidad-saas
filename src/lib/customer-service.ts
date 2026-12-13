import { z } from 'zod';
import { HttpError } from './errors';
import { withContext, type DbPool } from './db';
import { hashSecret, verifySecret } from './password';
import { assertNotLimited, recordFailure, clearFailures } from './rate-limit';
import { audit } from './audit';
import { changePinSchema, profileSchema } from './validation';
import type { Auth } from './auth-service';

export async function updateName(pool: DbPool, a: Auth, input: z.output<typeof profileSchema>) {
  const r = await withContext(pool, a.ctx, (c) => c.query('UPDATE customers SET name = $1 WHERE id = $2 RETURNING id', [input.name, a.customerId]));
  if (!r.rowCount) throw new HttpError(404, 'CUENTA_NO_ENCONTRADA', 'Cuenta no encontrada');
  return { ok: true };
}

export async function changePin(pool: DbPool, a: Auth, input: z.output<typeof changePinSchema>, ip: string) {
  const bucket = `pin:${a.customerId}`;
  await assertNotLimited(pool, [{ bucket, max: 5 }]);
  const phone = await withContext(pool, a.ctx, async (c) => (await c.query<{ phone: string }>('SELECT phone FROM customers WHERE id = $1', [a.customerId])).rows[0]?.phone);
  const cust = phone ? await withContext(pool, { kind: 'ANON' }, async (c) => (await c.query<{ pin_hash: string }>('SELECT * FROM auth_find_customer($1)', [phone])).rows[0]) : undefined;
  if (!cust || !(await verifySecret(cust.pin_hash, input.currentPin))) {
    await recordFailure(pool, [bucket]);
    throw new HttpError(401, 'PIN_INCORRECTO', 'El PIN actual no es correcto');
  }
  if (input.currentPin === input.newPin) throw new HttpError(400, 'PIN_IGUAL', 'El PIN nuevo debe ser distinto al actual');
  const hash = await hashSecret(input.newPin);
  await withContext(pool, a.ctx, async (c) => { await c.query('SELECT customer_set_pin($1,$2)', [hash, a.sid]); });
  await clearFailures(pool, [bucket]);
  return { ok: true };
}
