import Link from 'next/link';
import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import { dashboard } from '@/lib/admin-queries';
import { fmtDate, STATUS_LABEL } from '@/lib/format';
import SweepButton from '@/components/admin/SweepButton';
import { BarChart, Empty, Panel, Stat, StatusBadge } from '@/components/admin/bits';

export default async function AdminHome() {
  const a = (await getAuth('staff'))!;
  const d = await withContext(getPool(), a.ctx, dashboard);
  const t = d.totals;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Resumen de la plataforma</h1>
      <SweepButton />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Comercios" value={t.shops} />
        <Stat label="Clientes" value={t.customers} />
        <Stat label="Tarjetas creadas" value={t.cards} />
        <Stat label="Sellos entregados" value={t.stamps} hint={`${t.movements_7d} movimientos en 7 días · ${t.redemptions} canjes`} />
      </div>
      <Panel title="Comercios por estado">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(['TRIAL', 'ACTIVE', 'PENDING_PAYMENT', 'SUSPENDED', 'EXPIRED'] as const).map((s) => (
            <Link key={s} href={`/admin/comercios?status=${s}`} className="rounded-xl bg-slate-50 p-3 text-center hover:bg-slate-100">
              <p className="text-2xl font-bold">{d.counts[s]}</p><p className="text-xs text-slate-500">{STATUS_LABEL[s]}</p>
            </Link>
          ))}
        </div>
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Sellos por día (últimos 14 días)"><BarChart data={d.series.map((s) => ({ label: s.label, value: s.stamps }))} /></Panel>
        <Panel title="Comercios más activos (30 días)">
          {d.top.length === 0 ? <Empty>Aún no hay comercios.</Empty> : (
            <ul className="divide-y divide-slate-100">
              {d.top.map((s: any) => (
                <li key={s.id}><Link href={`/admin/comercios/${s.id}`} className="flex items-center justify-between py-2.5 hover:text-indigo-600">
                  <span className="font-medium">{s.name}</span><span className="text-sm text-slate-500">{s.stamps} sellos · {s.cards} tarjetas</span>
                </Link></li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Vencen o vencieron en los próximos 7 días">
        {d.expiring.length === 0 ? <Empty>Ningún comercio por vencer.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {d.expiring.map((s: any) => (
              <li key={s.id}><Link href={`/admin/comercios/${s.id}`} className="flex items-center justify-between gap-2 py-2.5">
                <span className="font-medium">{s.name}</span><span className="flex items-center gap-2 text-sm text-slate-500">{fmtDate(s.access_until)} <StatusBadge status={s.status} /></span>
              </Link></li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
