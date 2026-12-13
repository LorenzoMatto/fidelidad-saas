import { route, readJson, clientIp } from '@/lib/api';
import { getPool } from '@/lib/db';
import { customerRegister } from '@/lib/auth-service';
import { setSessionCookie } from '@/lib/guards';
import { customerRegisterSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const input = await readJson(req, customerRegisterSchema);
  const r = await customerRegister(getPool(), input, { ip: clientIp(req), ua: req.headers.get('user-agent') ?? undefined });
  await setSessionCookie('customer', r.sid, r.expiresAt);
  return { ok: true, card: r.card };
});
