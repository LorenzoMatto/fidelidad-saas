'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { inputCls } from '@/components/ui';
import { Panel } from './bits';

type Props = { shop: { id: string; name: string; planId: string | null; status: string; rawStatus: string }; plans: { id: string; name: string }[]; owners: { id: string; name: string; email: string }[] };
const small = 'rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50';
const L = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>{children}</label>;

export default function ShopActions({ shop, plans, owners }: Props) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(shop.name); const [planId, setPlanId] = useState(shop.planId ?? '');
  const [days, setDays] = useState('15');
  const [pay, setPay] = useState({ amountPyg: '', method: 'Transferencia', months: '1', planId: shop.planId ?? '', reactivate: true });
  const [owner, setOwner] = useState(owners[0]?.id ?? '');

  async function run(body: Record<string, unknown>, ok: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setMsg(null);
    try { const r = await post(`/api/admin/shops/${shop.id}`, body); setMsg({ ok: true, text: r.password ? `${ok} Nueva contraseña: ${r.password} (no se vuelve a mostrar)` : ok }); router.refresh(); }
    catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  const blocked = shop.rawStatus === 'SUSPENDED' || shop.status !== 'ACTIVE' && shop.status !== 'TRIAL';

  return (
    <Panel title="Gestión del comercio">
      {msg && <p role="status" className={`mb-4 break-words rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Estado de acceso</h3>
          <div className="flex flex-wrap gap-2">
            {blocked && <>
              <button disabled={busy} className={`${small} bg-emerald-600 text-white`} onClick={() => run({ op: 'reactivate', as: 'ACTIVE' }, 'Comercio reactivado como activo.')}>Reactivar (activo)</button>
              <button disabled={busy} className={`${small} bg-sky-600 text-white`} onClick={() => run({ op: 'reactivate', as: 'TRIAL' }, 'Comercio reactivado en prueba.')}>Reactivar (prueba)</button>
            </>}
            {shop.rawStatus !== 'SUSPENDED' && <button disabled={busy} className={`${small} bg-red-600 text-white`} onClick={() => run({ op: 'status', status: 'SUSPENDED' }, 'Comercio suspendido. Conserva toda su información.', `¿Suspender ${shop.name}? No podrá entregar sellos ni administrar, pero conserva sus datos.`)}>Suspender</button>}
            {shop.rawStatus !== 'PENDING_PAYMENT' && shop.status !== 'PENDING_PAYMENT' && <button disabled={busy} className={`${small} bg-amber-100 text-amber-900`} onClick={() => run({ op: 'status', status: 'PENDING_PAYMENT' }, 'Marcado como pendiente de pago.', '¿Marcar como pendiente de pago? Se bloquea la entrega de sellos.')}>Pendiente de pago</button>}
            {shop.rawStatus !== 'EXPIRED' && <button disabled={busy} className={`${small} bg-slate-200 text-slate-800`} onClick={() => run({ op: 'status', status: 'EXPIRED' }, 'Marcado como vencido.', '¿Marcar como vencido? Se bloquea la entrega de sellos.')}>Marcar vencido</button>}
          </div>
          <h3 className="pt-2 text-sm font-semibold text-slate-900">Extender acceso gratis</h3>
          <div className="flex items-end gap-2">
            <div className="w-28"><L label="Días"><input className={inputCls} type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} /></L></div>
            <button disabled={busy} className={`${small} bg-slate-900 text-white`} onClick={() => run({ op: 'extend', days }, `Acceso extendido ${days} días.`)}>Extender</button>
          </div>
          <div className="flex gap-2">{[7, 15, 30].map((n) => <button key={n} type="button" className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-medium" onClick={() => setDays(String(n))}>{n} días</button>)}</div>
        </section>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Registrar pago</h3>
          <div className="grid grid-cols-2 gap-2">
            <L label="Monto (Gs.)"><input className={inputCls} type="number" min={0} value={pay.amountPyg} onChange={(e) => setPay({ ...pay, amountPyg: e.target.value })} /></L>
            <L label="Meses cubiertos"><input className={inputCls} type="number" min={1} max={24} value={pay.months} onChange={(e) => setPay({ ...pay, months: e.target.value })} /></L>
            <L label="Método"><select className={inputCls} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{['Efectivo', 'Transferencia', 'Tarjeta', 'Otro'].map((m) => <option key={m}>{m}</option>)}</select></L>
            <L label="Plan"><select className={inputCls} value={pay.planId} onChange={(e) => setPay({ ...pay, planId: e.target.value })}><option value="">Sin cambios</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></L>
          </div>
          {shop.rawStatus === 'SUSPENDED' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pay.reactivate} onChange={(e) => setPay({ ...pay, reactivate: e.target.checked })} /> Reactivar al registrar el pago</label>}
          <button disabled={busy || pay.amountPyg === ''} className={`${small} bg-emerald-600 text-white`} onClick={() => run({ op: 'payment', ...pay }, 'Pago registrado y acceso actualizado.')}>Registrar pago</button>
        </section>
        <section className="space-y-3 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">Datos del comercio</h3>
          <L label="Nombre"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></L>
          <L label="Plan"><select className={inputCls} value={planId} onChange={(e) => setPlanId(e.target.value)}><option value="">Sin plan</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></L>
          <button disabled={busy || name.trim().length < 2} className={`${small} bg-slate-900 text-white`} onClick={() => run({ op: 'update', name, planId }, 'Datos guardados.')}>Guardar</button>
        </section>
        <section className="space-y-3 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">Soporte: contraseña del dueño</h3>
          {owners.length === 0 ? <p className="text-sm text-slate-500">No hay dueños asignados.</p> : <>
            <select className={inputCls} value={owner} onChange={(e) => setOwner(e.target.value)}>{owners.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.email}</option>)}</select>
            <button disabled={busy} className={`${small} bg-slate-200 text-slate-900`} onClick={() => run({ op: 'reset_owner_password', userId: owner }, 'Contraseña restablecida y sesiones cerradas.', '¿Generar una contraseña nueva? Se cerrarán sus sesiones abiertas.')}>Generar contraseña nueva</button>
          </>}
        </section>
      </div>
    </Panel>
  );
}
