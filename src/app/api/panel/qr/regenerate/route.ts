import { route, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { regenerateQr } from '@/lib/shop-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER']);
  await withContext(getPool(), a.ctx, (c) => regenerateQr(c, { userId: a.userId!, shopId: a.shopId! }, clientIp(req)));
  return { ok: true };
});
