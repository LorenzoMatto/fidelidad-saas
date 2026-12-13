import { route, readJson } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { identify, identifySchema } from '@/lib/stamp-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER', 'CASHIER']);
  const input = await readJson(req, identifySchema);
  return withContext(getPool(), a.ctx, (c) => identify(c, { userId: a.userId!, shopId: a.shopId! }, input));
});
