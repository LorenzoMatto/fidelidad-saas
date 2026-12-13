import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { planSchema, savePlan } from '@/lib/admin-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['SUPER_ADMIN']);
  const p = await readJson(req, planSchema);
  return withContext(getPool(), a.ctx, (c) => savePlan(c, a.userId!, null, p, clientIp(req)));
});
