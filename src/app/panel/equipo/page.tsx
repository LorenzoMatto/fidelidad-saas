import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { shopHeader, team } from '@/lib/shop-queries';
import TeamManager from '@/components/panel/TeamManager';

export default async function Equipo() {
  const a = await requirePanel(['OWNER']);
  const [members, shop] = await withContext(getPool(), a.ctx, async (c) => [await team(c), await shopHeader(c)] as const);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Equipo de caja</h1>
      <TeamManager members={members.map((m) => ({ id: m.id, name: m.name, email: m.email, active: m.active }))} limit={shop?.max_cashiers ?? null} writable={shop?.writable ?? false} />
    </div>
  );
}
