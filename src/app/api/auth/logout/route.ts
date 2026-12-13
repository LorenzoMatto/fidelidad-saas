import { z } from 'zod';
import { route, readJson } from '@/lib/api';
import { getPool } from '@/lib/db';
import { revokeSession } from '@/lib/auth-service';
import { clearSessionCookie, getAuth } from '@/lib/guards';

export const POST = route(async (req) => {
  const { kind } = await readJson(req, z.object({ kind: z.enum(['staff', 'customer']) }));
  const a = await getAuth(kind);
  if (a) await revokeSession(getPool(), a.sid); // revocación real en el servidor, no solo borrar la cookie
  await clearSessionCookie(kind);
  return { ok: true };
});
