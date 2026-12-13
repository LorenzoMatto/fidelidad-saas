import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/guards';
import { getPool, withContext } from '@/lib/db';
import { memberships } from '@/lib/auth-service';
import { dashboard } from '@/lib/shop-queries';
import { shopNotifications } from '@/lib/sweep';
import Notices from '@/components/panel/Notices';
import { fmtDateTime } from '@/lib/format';
import LogoutButton from '@/components/LogoutButton';
import ShopPicker from '@/components/ShopPicker';
import { Shell } from '@/components/ui';
import { BarChart, Empty, Panel, Stat } from '@/components/admin/bits';

export default async function PanelHome() {
  const a = await getAuth('staff');
  if (!a || a.kind === 'CUSTOMER') redirect('/staff/login');
  if (a.kind === 'SUPER_ADMIN') redirect('/admin');
  if (a.kind === 'NO_SHOP') {
    const shops = await memberships(getPool(), a.userId!);
    return (<Shell title="Elegí tu comercio"><ShopPicker shops={shops.map((s) => ({ id: s.shop_id, name: s.shop_name }))} /><LogoutButton kind="staff" to="/staff/login" /></Shell>);
  }
  const [d, notices] = await withContext(getPool(), a.ctx, async (c) => [await dashboard(c), await shopNotifications(c)] as const);
  const t = d.totals;
  const verb = (r: any) => r.type === 'STAMP' ? `${r.n > 0 ? '+' : ''}${r.n} sello${Math.abs(r.n) === 1 ? '' : 's'}` : r.type === 'REDEEM' ? `canjeó ${r.detail}` : 'se unió al programa';
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Resumen</h1>
      <Notices items={notices} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Clientes" value={t.cards} hint={`${t.new_7d} nuevos en 7 días${t.blocked_cards ? ` · ${t.blocked_cards} bloqueados` : ''}`} />
        <Stat label="Sellos entregados" value={t.stamps} hint={`${t.stamps_7d} en 7 días`} />
        <Stat label="Premios disponibles" value={t.available_rewards} hint="desbloqueados sin canjear" />
        <Stat label="Premios canjeados" value={t.redeemed} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Sellos por día (14 días)"><BarChart data={d.series.map((s) => ({ label: s.label, value: s.stamps }))} /></Panel>
        <Panel title="Clientes con más sellos">
          {d.top.length === 0 ? <Empty>Todavía no hay clientes. Mostrá tu QR en el mostrador.</Empty> : (
            <ul className="divide-y divide-stone-100">{d.top.map((c: any) => (
              <li key={c.id}><Link href={`/panel/clientes/${c.id}`} className="flex items-center justify-between py-2.5 hover:text-teal-700"><span className="font-medium">{c.name}</span><span className="text-sm text-slate-500">{c.stamps_current} / {c.total_stamps}</span></Link></li>))}</ul>)}
        </Panel>
      </div>
      <Panel title="Actividad reciente">
        {d.recent.length === 0 ? <Empty>Sin actividad todavía.</Empty> : (
          <ul className="divide-y divide-stone-100 text-sm">{d.recent.map((r: any, i: number) => (
            <li key={i} className="flex items-center justify-between gap-3 py-2.5">
              <span><b>{r.customer}</b> {verb(r)}{r.staff ? <span className="text-slate-500"> · {r.staff}</span> : null}</span>
              <span className="shrink-0 text-xs text-slate-500">{fmtDateTime(r.created_at)}</span></li>))}</ul>)}
      </Panel>
    </div>
  );
}
