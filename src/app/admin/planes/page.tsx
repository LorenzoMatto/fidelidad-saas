import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import { listPlans } from '@/lib/admin-queries';
import { Panel } from '@/components/admin/bits';
import PlanForm from '@/components/admin/PlanForm';

export default async function Planes() {
  const a = (await getAuth('staff'))!;
  const plans = await withContext(getPool(), a.ctx, listPlans);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Planes y límites</h1>
      <p className="text-sm text-slate-600">Los límites vacíos significan ilimitado. Se aplican al crear cajeros, programas y clientes en las próximas etapas.</p>
      {plans.map((p: any) => (<Panel key={p.id} title={`${p.name} · ${p.shops} comercio(s)`}><PlanForm plan={{ id: p.id, name: p.name, pricePyg: p.price_pyg, maxCustomers: p.max_customers, maxCashiers: p.max_cashiers, maxPrograms: p.max_programs, graceDays: p.grace_days, active: p.active }} /></Panel>))}
      <Panel title="Nuevo plan"><PlanForm /></Panel>
    </div>
  );
}
