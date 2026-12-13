import { route, readJson, clientIp } from '@/lib/api';
import { getPool } from '@/lib/db';
import { requireCustomer } from '@/lib/guards';
import { changePin } from '@/lib/customer-service';
import { changePinSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const a = await requireCustomer();
  return changePin(getPool(), a, await readJson(req, changePinSchema), clientIp(req));
});
