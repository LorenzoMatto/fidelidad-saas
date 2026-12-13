import Link from 'next/link';
import { z } from 'zod';
import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import { listAudit, PAGE_SIZE } from '@/lib/admin-queries';
import { ACTION_LABEL, fmtDateTime } from '@/lib/format';
import { Empty, Pager, Panel } from '@/components/admin/bits';
import { inputCls } from '@/components/ui';

export default async function Auditoria({ searchParams }: { searchParams: Promise<{ shop?: string; action?: string; page?: string }> }) {
  const sp = await searchParams;
  const shopId = z.string().uuid().safeParse(sp.shop).data;
  const action = sp.action && ACTION_LABEL[sp.action] ? sp.action : undefined;
  const a = (await getAuth('staff'))!;
  const { rows, total, page } = await withContext(getPool(), a.ctx, (c) => listAudit(c, { shopId, action, page: Number(sp.page) || 1 }));
  const base = `/admin/auditoria?${new URLSearchParams({ ...(shopId ? { shop: shopId } : {}), ...(action ? { action } : {}) })}`;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Registro de auditoría <span className="text-base font-normal text-slate-500">({total})</span></h1>
      <form className="grid gap-2 sm:grid-cols-[1fr_auto]">
        {shopId && <input type="hidden" name="shop" value={shopId} />}
        <select name="action" defaultValue={action ?? ''} className={inputCls}><option value="">Todas las acciones</option>{Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white">Filtrar</button>
      </form>
      {shopId && <Link href="/admin/auditoria" className="inline-block text-sm text-indigo-600 hover:underline">Quitar filtro de comercio</Link>}
      <Panel>
        {rows.length === 0 ? <Empty>No hay registros.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r: any) => (
              <li key={r.id} className="py-3 text-sm">
                <div className="flex flex-wrap justify-between gap-1"><b>{ACTION_LABEL[r.action] ?? r.action}</b><span className="text-xs text-slate-500">{fmtDateTime(r.created_at)}</span></div>
                <p className="text-slate-500">{r.shop_name ?? 'Plataforma'} · {r.actor_name ?? { CUSTOMER: 'Cliente', SYSTEM: 'Sistema' }[r.actor_type as string] ?? r.actor_type}{r.ip ? ` · ${r.ip}` : ''}</p>
                {(r.before || r.after) && <details className="mt-1"><summary className="cursor-pointer text-xs text-indigo-600">Ver cambios</summary>
                  <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-50 p-2 text-xs">{JSON.stringify({ antes: r.before, despues: r.after }, null, 1)}</pre></details>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Pager base={base} page={page} total={total} size={PAGE_SIZE} />
    </div>
  );
}
