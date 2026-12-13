import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { redeemReward, redeemSchema } from '@/lib/stamp-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER', 'CASHIER']);
  const input = await readJson(req, redeemSchema);
  return withContext(getPool(), a.ctx, (c) => redeemReward(c, { userId: a.userId!, shopId: a.shopId! }, input, clientIp(req)));
});
