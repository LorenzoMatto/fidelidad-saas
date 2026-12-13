import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { cashierSchema, createCashier } from '@/lib/shop-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER']);
  const input = await readJson(req, cashierSchema);
  return withContext(getPool(), a.ctx, (c) => createCashier(c, { userId: a.userId!, shopId: a.shopId! }, input, clientIp(req)));
});
