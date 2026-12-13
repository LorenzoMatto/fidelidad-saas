import { route, readJson, clientIp } from '@/lib/api';
import { getPool } from '@/lib/db';
import { staffLogin } from '@/lib/auth-service';
import { setSessionCookie } from '@/lib/guards';
import { staffLoginSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const input = await readJson(req, staffLoginSchema);
  const r = await staffLogin(getPool(), input, { ip: clientIp(req), ua: req.headers.get('user-agent') ?? undefined });
  await setSessionCookie('staff', r.sid, r.expiresAt);
  return { ok: true, role: r.role, name: r.name, needsShop: r.needsShop, shops: r.shops.map((s) => ({ id: s.shop_id, name: s.shop_name, role: s.member_role })) };
});
