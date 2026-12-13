import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { customerDetail } from '@/lib/shop-queries';
import { fmtDate, fmtDateTime } from '@/lib/format';
import CardView from '@/components/CardView';
import { Empty, Panel } from '@/components/admin/bits';
import BlockButton from '@/components/BlockButton';

export default async function ClienteDetalle({ params }: { params: Promise<{ id: string }> }) {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const a = await requirePanel();
  const d = await withContext(getPool(), a.ctx, (c) => customerDetail(c, id.data!));
  if (!d) notFound();
  const { card } = d;
  return (
    <div className="space-y-5">
      <Link href="/panel/clientes" className="text-sm text-slate-500 hover:underline">← Clientes</Link>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <CardView title={card.display_name} subtitle={card.name} primary={card.primary_color} secondary={card.secondary_color} total={card.total_stamps} stamps={Math.min(card.stamps_current, card.total_stamps)} logoUrl={card.logo_url} imageUrl={card.card_image_url} />
          <Panel>
            <p className="font-semibold">{card.name}</p>
            <p className="text-sm text-slate-500">{card.phone.replace(/^595/, '0')} · cliente desde {fmtDate(card.created_at)}</p>
            {card.status === 'BLOCKED' && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">Cliente bloqueado: no recibe sellos ni canjes. Su historial se conserva.</p>}
            {a.kind === 'OWNER' && <div className="mt-3"><BlockButton cardId={card.id} blocked={card.status === 'BLOCKED'} name={card.name} /></div>}
          </Panel>
        </div>
        <Panel title="Premios">
          {d.rewards.length === 0 ? <Empty>Sin premios configurados.</Empty> : (
            <ul className="divide-y divide-stone-100 text-sm">{d.rewards.map((r: any) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2.5">
                <span className={r.active ? '' : 'text-slate-400 line-through'}>{r.name} <span className="text-slate-500">· {r.stamps_required} sellos</span></span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${r.redeemed ? 'bg-slate-200 text-slate-700' : r.unlocked ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-slate-500'}`}>
                  {r.redeemed ? 'Canjeado' : r.unlocked ? 'Disponible' : `Faltan ${r.stamps_required - card.stamps_current}`}</span></li>))}</ul>)}
        </Panel>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Historial de sellos">
          {d.movements.length === 0 ? <Empty>Sin movimientos.</Empty> : (
            <ul className="divide-y divide-stone-100 text-sm">{d.movements.map((m: any, i: number) => (
              <li key={i} className="flex justify-between gap-2 py-2"><span>{m.method === 'RESET' ? <b>🔄 Tarjeta reiniciada tras el canje final</b> : <><b>{m.delta > 0 ? '+' : ''}{m.delta}</b> sello{Math.abs(m.delta) === 1 ? '' : 's'}{m.method === 'MANUAL' && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">manual</span>} <span className="text-slate-500">· {m.staff ?? '—'}</span></>}</span><span className="text-xs text-slate-500">{fmtDateTime(m.created_at)}</span></li>))}</ul>)}
        </Panel>
        <Panel title="Premios canjeados">
          {d.redemptions.length === 0 ? <Empty>Todavía no canjeó premios.</Empty> : (
            <ul className="divide-y divide-stone-100 text-sm">{d.redemptions.map((m: any, i: number) => (
              <li key={i} className="flex justify-between gap-2 py-2"><span><b>{m.reward}</b> <span className="text-slate-500">· {m.staff ?? '—'}</span></span><span className="text-xs text-slate-500">{fmtDateTime(m.created_at)}</span></li>))}</ul>)}
        </Panel>
      </div>
    </div>
  );
}
