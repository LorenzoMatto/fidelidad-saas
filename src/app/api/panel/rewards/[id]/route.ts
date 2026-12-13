import { route, readJson, clientIp, uuidParam } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { rewardSchema, saveReward } from '@/lib/shop-service';

export const POST = route<{ id: string }>(async (req, { params }) => {
  const a = await requireStaff(['OWNER']);
  const id = await uuidParam(params, 'PREMIO_NO_ENCONTRADO');
  const input = await readJson(req, rewardSchema);
  return withContext(getPool(), a.ctx, (c) => saveReward(c, { userId: a.userId!, shopId: a.shopId! }, id, input, clientIp(req)));
});
