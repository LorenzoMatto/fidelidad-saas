import { route, readJson, clientIp, uuidParam } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { applyCashierOp, cashierOpSchema } from '@/lib/shop-service';

export const POST = route<{ id: string }>(async (req, { params }) => {
  const a = await requireStaff(['OWNER']);
  const id = await uuidParam(params, 'CAJERO_NO_ENCONTRADO');
  const op = await readJson(req, cashierOpSchema);
  return withContext(getPool(), a.ctx, (c) => applyCashierOp(c, { userId: a.userId!, shopId: a.shopId! }, id, op, clientIp(req)));
});
