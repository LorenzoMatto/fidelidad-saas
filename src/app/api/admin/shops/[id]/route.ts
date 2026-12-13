import { z } from 'zod';
import { route, readJson, clientIp } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { applyShopOp, shopOpSchema } from '@/lib/admin-service';
import { HttpError } from '@/lib/errors';

export const POST = route<{ id: string }>(async (req, { params }) => {
  const a = await requireStaff(['SUPER_ADMIN']);
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) throw new HttpError(404, 'COMERCIO_NO_ENCONTRADO', 'Comercio no encontrado');
  const op = await readJson(req, shopOpSchema);
  return withContext(getPool(), a.ctx, (c) => applyShopOp(c, a.userId!, id.data, op, clientIp(req)));
});
