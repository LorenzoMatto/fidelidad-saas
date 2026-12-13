import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { joinShop } from '@/lib/auth-service';
import { requireCustomer } from '@/lib/guards';
import { joinSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const a = await requireCustomer();
  const { shopCode } = await readJson(req, joinSchema);
  return withContext(getPool(), a.ctx, (c) => joinShop(c, a.customerId!, shopCode, clientIp(req)));
});
