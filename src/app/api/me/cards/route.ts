import { route } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireCustomer } from '@/lib/guards';
import { myCards } from '@/lib/customer-queries';

export const GET = route(async () => {
  const a = await requireCustomer();
  return { cards: await withContext(getPool(), a.ctx, myCards) };
});
