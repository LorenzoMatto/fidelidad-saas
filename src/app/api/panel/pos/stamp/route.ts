import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { addStamps, stampSchema } from '@/lib/stamp-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER', 'CASHIER']);
  const input = await readJson(req, stampSchema);
  return withContext(getPool(), a.ctx, (c) => addStamps(c, { userId: a.userId!, shopId: a.shopId! }, input, clientIp(req)));
});
