import { route, readJson } from '@/lib/api';
import { getPool } from '@/lib/db';
import { selectShop } from '@/lib/auth-service';
import { getAuth } from '@/lib/guards';
import { selectShopSchema } from '@/lib/validation';
import { unauthorized } from '@/lib/errors';

export const POST = route(async (req) => {
  const { shopId } = await readJson(req, selectShopSchema);
  const a = await getAuth('staff');
  if (!a) throw unauthorized();
  const m = await selectShop(getPool(), a, shopId);
  return { ok: true, shop: m.shop_name, role: m.member_role };
});
