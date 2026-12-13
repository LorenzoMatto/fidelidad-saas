import Link from 'next/link';
import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { customersList, PAGE_SIZE } from '@/lib/shop-queries';
import { fmtDate } from '@/lib/format';
import { Empty, Pager, Panel } from '@/components/admin/bits';
import { inputCls } from '@/components/ui';

export default async function Clientes({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const sp = await searchParams;
  const a = await requirePanel();
  const { rows, total, page } = await withContext(getPool(), a.ctx, (c) => customersList(c, { q: sp.q?.slice(0, 60), page: Number(sp.page) || 1 }));
  const base = `/panel/clientes?${new URLSearchParams(sp.q ? { q: sp.q } : {})}`;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Clientes <span className="text-base font-normal text-slate-500">({total})</span></h1>
      <form className="flex gap-2"><input name="q" defaultValue={sp.q} placeholder="Buscar por nombre o teléfono" className={inputCls} /><button className="rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white">Buscar</button></form>
      <Panel>
        {rows.length === 0 ? <Empty>{sp.q ? 'Sin resultados.' : 'Todavía no hay clientes registrados.'}</Empty> : (
          <ul className="divide-y divide-stone-100">{rows.map((r: any) => (
            <li key={r.id}><Link href={`/panel/clientes/${r.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-teal-700">
              <div className="min-w-0"><p className="truncate font-semibold">{r.name} {r.status === 'BLOCKED' && <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">Bloqueado</span>}</p>
                <p className="text-xs text-slate-500">{r.phone.replace(/^595/, '0')} · último sello {fmtDate(r.last_stamp_at)}</p></div>
              <span className="shrink-0 rounded-full bg-teal-50 px-3 py-1 text-sm font-bold text-teal-800">{r.stamps_current}/{r.total_stamps}</span>
            </Link></li>))}</ul>)}
      </Panel>
      <Pager base={base} page={page} total={total} size={PAGE_SIZE} />
    </div>
  );
}
