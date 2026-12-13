import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getPool, withContext } from '@/lib/db';
import { getAuth } from '@/lib/guards';
import { listPlans, shopDetail } from '@/lib/admin-queries';
import { ACTION_LABEL, fmtDate, fmtDateTime, fmtGs } from '@/lib/format';
import { Empty, Panel, Stat, StatusBadge } from '@/components/admin/bits';
import ShopActions from '@/components/admin/ShopActions';

export default async function ShopPage({ params }: { params: Promise<{ id: string }> }) {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const a = (await getAuth('staff'))!;
  const [d, plans] = await withContext(getPool(), a.ctx, async (c) => [await shopDetail(c, id.data!), await listPlans(c)] as const);
  if (!d) notFound();
  const { shop, stats } = d;
  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/comercios" className="text-sm text-slate-500 hover:underline">← Comercios</Link>
        <div className="mt-1 flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{shop.name}</h1><StatusBadge status={shop.status} /></div>
        <p className="text-sm text-slate-500">{shop.slug} · {shop.plan_name ?? 'Sin plan'} · Acceso hasta <b>{fmtDate(shop.access_until)}</b> · Alta {fmtDate(shop.created_at)}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Tarjetas" value={stats.cards} /><Stat label="Sellos" value={stats.stamps} /><Stat label="Canjes" value={stats.redemptions} /><Stat label="Último sello" value={<span className="text-base">{fmtDateTime(stats.last_stamp_at)}</span>} />
      </div>
      <Panel title="Uso del plan">
        <div className="grid grid-cols-3 gap-3 text-center text-sm">
          {([['Clientes', d.usage.clients, d.usage.max_customers], ['Cajeros activos', d.usage.cashiers, d.usage.max_cashiers], ['Programas', d.usage.programs, d.usage.max_programs]] as const).map(([label, used, max]) => (
            <div key={label} className="rounded-xl bg-slate-50 p-3"><p className={`text-xl font-bold ${max != null && used >= max ? 'text-red-600' : ''}`}>{used}<span className="text-sm font-normal text-slate-500"> / {max ?? '∞'}</span></p><p className="text-xs text-slate-500">{label}</p></div>))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Período de gracia tras vencer: {d.usage.grace_days} días. Luego pasa a «Vencido».</p>
      </Panel>
      <ShopActions shop={{ id: shop.id, name: shop.name, planId: shop.plan_id, status: shop.status, rawStatus: shop.raw_status }}
        plans={plans.map((p: any) => ({ id: p.id, name: p.name }))} owners={d.members.filter((m: any) => m.role === 'OWNER').map((m: any) => ({ id: m.id, name: m.name, email: m.email }))} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Usuarios">
          <ul className="divide-y divide-slate-100 text-sm">{d.members.map((m: any) => (
            <li key={m.id} className="flex items-center justify-between py-2"><span><b>{m.name}</b> <span className="text-slate-500">{m.email}</span></span>
              <span className="text-xs text-slate-500">{m.role === 'OWNER' ? 'Dueño' : 'Cajero'}{m.active && m.user_active ? '' : ' · inactivo'}</span></li>))}</ul>
        </Panel>
        <Panel title="Programa de fidelización">
          {d.programs.length === 0 ? <Empty>Sin programas.</Empty> : d.programs.map((p: any) => (
            <div key={p.id} className="mb-3 last:mb-0">
              <p className="font-medium">{p.name} <span className="text-sm font-normal text-slate-500">· {p.total_stamps} sellos · premios {p.reveal_rewards ? 'visibles' : 'ocultos'}{p.active ? '' : ' · inactivo'}</span></p>
              <ul className="mt-1 text-sm text-slate-600">{d.rewards.filter((r: any) => r.program_id === p.id).map((r: any) => <li key={r.id}>{r.stamps_required} sellos → {r.name}{r.active ? '' : ' (inactivo)'}</li>)}</ul>
            </div>))}
          {d.qrCode && <p className="mt-3 break-all rounded-lg bg-slate-50 p-2 font-mono text-xs">/c/{d.qrCode}</p>}
        </Panel>
        <Panel title="Historial de pagos">
          {d.payments.length === 0 ? <Empty>Sin pagos registrados.</Empty> : (
            <ul className="divide-y divide-slate-100 text-sm">{d.payments.map((p: any, i: number) => (
              <li key={i} className="flex justify-between gap-2 py-2"><span>{fmtDate(p.created_at)} · {p.method}</span><span className="text-right"><b>{fmtGs(p.amount_pyg)}</b><br /><span className="text-xs text-slate-500">cubre hasta {fmtDate(p.period_end)}</span></span></li>))}</ul>)}
        </Panel>
        <Panel title="Accesos otorgados">
          <ul className="divide-y divide-slate-100 text-sm">{d.subscriptions.map((s: any, i: number) => (
            <li key={i} className="flex justify-between py-2"><span>{{ TRIAL: 'Prueba', PAID: 'Pago', EXTENSION: 'Extensión gratuita' }[s.kind as string]}</span><span className="text-slate-500">{fmtDate(s.starts_at)} → {fmtDate(s.ends_at)}</span></li>))}</ul>
        </Panel>
      </div>
      <Panel title="Actividad reciente" action={<Link className="text-sm text-indigo-600 hover:underline" href={`/admin/auditoria?shop=${shop.id}`}>Ver todo</Link>}>
        {d.activity.length === 0 ? <Empty>Sin actividad registrada.</Empty> : (
          <ul className="divide-y divide-slate-100 text-sm">{d.activity.map((x: any, i: number) => (
            <li key={i} className="flex justify-between gap-2 py-2"><span>{ACTION_LABEL[x.action] ?? x.action} <span className="text-slate-500">· {x.actor_name ?? { CUSTOMER: 'Cliente', SYSTEM: 'Sistema' }[x.actor_type as string] ?? x.actor_type}</span></span><span className="shrink-0 text-xs text-slate-500">{fmtDateTime(x.created_at)}</span></li>))}</ul>)}
      </Panel>
    </div>
  );
}
