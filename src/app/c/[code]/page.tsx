import { notFound, redirect } from 'next/navigation';
import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import JoinForm from './JoinForm';
import JoinExisting from './JoinExisting';

export const dynamic = 'force-dynamic';

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const shop = await withContext(getPool(), { kind: 'ANON' }, async (c) => (await c.query('SELECT * FROM public_shop_by_code($1)', [code])).rows[0]);
  if (!shop) notFound();
  const view = { name: shop.shop_name, color: shop.primary_color, welcome: shop.welcome_text, terms: shop.terms, total: shop.total_stamps, writable: shop.writable };

  // Cliente que ya tiene cuenta: con el mismo QR suma (o abre) la tarjeta de este comercio sin registrarse otra vez.
  const auth = await getAuth('customer');
  if (auth && auth.kind === 'CUSTOMER') {
    const card = await withContext(getPool(), auth.ctx, async (c) => (await c.query<{ id: string }>('SELECT id FROM cards WHERE shop_id = $1', [shop.shop_id])).rows[0]);
    if (card) redirect(`/cuenta/${card.id}`);
    return <JoinExisting code={code} shop={view} />;
  }
  return <JoinForm code={code} shop={view} />;
}
