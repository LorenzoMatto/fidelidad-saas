import Link from 'next/link';
import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import { listShops, PAGE_SIZE } from '@/lib/admin-queries';
import { fmtDate, STATUS_LABEL } from '@/lib/format';
import { Empty, Pager, Panel, StatusBadge } from '@/components/admin/bits';
import { inputCls } from '@/components/ui';

export default async function Comercios({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const a = (await getAuth('staff'))!;
  const { rows, total, page } = await withContext(getPool(), a.ctx, (c) => listShops(c, { q: sp.q?.slice(0, 80), status: sp.status && STATUS_LABEL[sp.status] ? sp.status : undefined, page: Number(sp.page) || 1 }));
  const base = `/admin/comercios?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}) })}`;
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Comercios <span className="text-base font-normal text-slate-500">({total})</span></h1>
        <Link href="/admin/comercios/nuevo" className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500">+ Nuevo</Link>
      </div>
      <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <input name="q" defaultValue={sp.q} placeholder="Buscar por nombre o identificador" className={inputCls} />
        <select name="status" defaultValue={sp.status ?? ''} className={inputCls}>
          <option value="">Todos los estados</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white">Filtrar</button>
      </form>
      <Panel>
        {rows.length === 0 ? <Empty>No hay comercios con esos filtros.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((s: any) => (
              <li key={s.id}>
                <Link href={`/admin/comercios/${s.id}`} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div><p className="font-semibold">{s.name}</p><p className="text-xs text-slate-500">{s.slug} · {s.plan_name ?? 'Sin plan'}</p></div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
                    <span>{s.cards} tarjetas · {s.stamps} sellos</span><span>Vence {fmtDate(s.access_until)}</span><StatusBadge status={s.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Pager base={base} page={page} total={total} size={PAGE_SIZE} />
    </div>
  );
}
