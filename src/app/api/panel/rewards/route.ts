import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { rewardSchema, saveReward } from '@/lib/shop-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER']);
  const input = await readJson(req, rewardSchema);
  return withContext(getPool(), a.ctx, (c) => saveReward(c, { userId: a.userId!, shopId: a.shopId! }, null, input, clientIp(req)));
});
