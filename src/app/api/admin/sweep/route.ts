import { route } from '@/lib/api';
import { getPool } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { runSweep } from '@/lib/sweep';

export const POST = route(async () => {
  const a = await requireStaff(['SUPER_ADMIN']);
  return { ok: true, ...(await runSweep(getPool(), { kind: 'SUPER_ADMIN', userId: a.userId! })) };
});
