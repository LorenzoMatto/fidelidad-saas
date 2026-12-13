import { route, readJson, clientIp, uuidParam } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { cardOpSchema, setCardStatus } from '@/lib/shop-service';

export const POST = route<{ id: string }>(async (req, { params }) => {
  const a = await requireStaff(['OWNER']);
  const id = await uuidParam(params, 'CLIENTE_NO_ENCONTRADO');
  const { op } = await readJson(req, cardOpSchema);
  return withContext(getPool(), a.ctx, (c) => setCardStatus(c, { userId: a.userId!, shopId: a.shopId! }, id, op, clientIp(req)));
});
