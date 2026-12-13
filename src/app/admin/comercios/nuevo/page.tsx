import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import { listPlans } from '@/lib/admin-queries';
import NewShopForm from '@/components/admin/NewShopForm';

export default async function NuevoComercio() {
  const a = (await getAuth('staff'))!;
  const plans = (await withContext(getPool(), a.ctx, listPlans)).filter((p: any) => p.active);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Nuevo comercio</h1>
      <NewShopForm plans={plans.map((p: any) => ({ id: p.id, name: p.name }))} />
    </div>
  );
}
