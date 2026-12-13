import { route } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { shopSummary } from '@/lib/queries';

export const GET = route(async () => {
  const a = await requireStaff(['OWNER', 'CASHIER']);
  return withContext(getPool(), a.ctx, shopSummary);
});
