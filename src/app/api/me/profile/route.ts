import { route, readJson } from '@/lib/api';
import { getPool } from '@/lib/db';
import { requireCustomer } from '@/lib/guards';
import { updateName } from '@/lib/customer-service';
import { profileSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const a = await requireCustomer();
  return updateName(getPool(), a, await readJson(req, profileSchema));
});
