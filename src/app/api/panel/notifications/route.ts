import { route } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { markNotificationsRead } from '@/lib/sweep';

export const POST = route(async () => {
  const a = await requireStaff(['OWNER', 'CASHIER']);
  await withContext(getPool(), a.ctx, markNotificationsRead);
  return { ok: true };
});
