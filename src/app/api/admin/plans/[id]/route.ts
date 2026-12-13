import { z } from 'zod';
import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { planSchema, savePlan } from '@/lib/admin-service';
import { HttpError } from '@/lib/errors';

export const POST = route<{ id: string }>(async (req, { params }) => {
  const a = await requireStaff(['SUPER_ADMIN']);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) throw new HttpError(404, 'PLAN_NO_ENCONTRADO', 'Plan no encontrado');
  const p = await readJson(req, planSchema);
  return withContext(getPool(), a.ctx, (c) => savePlan(c, a.userId!, id.data, p, clientIp(req)));
});
