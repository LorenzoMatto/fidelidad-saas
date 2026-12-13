import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { createShop, createShopSchema } from '@/lib/admin-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['SUPER_ADMIN']);
  const input = await readJson(req, createShopSchema);
  return withContext(getPool(), a.ctx, (c) => createShop(c, a.userId!, input, clientIp(req)));
});
