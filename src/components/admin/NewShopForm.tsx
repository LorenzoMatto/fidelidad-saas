'use client';
import Link from 'next/link';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { btnCls, inputCls } from '@/components/ui';
import { Panel } from './bits';

type Created = { shopId: string; slug: string; qrCode: string; ownerEmail: string; ownerPassword: string | null };
const L = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>
);

export default function NewShopForm({ plans }: { plans: { id: string; name: string }[] }) {
  const [f, setF] = useState({ name: '', slug: '', planId: '', trialDays: '15', totalStamps: '10', ownerName: '', ownerEmail: '', ownerPassword: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState<Created | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try { setDone(await post<Created>('/api/admin/shops', f)); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  if (done) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return (
      <Panel title="Comercio creado">
        <div className="space-y-3 text-sm">
          <p>Entregá estos datos al dueño. {done.ownerPassword && <b>La contraseña no se vuelve a mostrar.</b>}</p>
          <dl className="grid gap-1 rounded-xl bg-slate-50 p-4 font-mono text-xs sm:text-sm">
            <div><dt className="inline text-slate-500">Panel: </dt><dd className="inline">{origin}/staff/login</dd></div>
            <div><dt className="inline text-slate-500">Email: </dt><dd className="inline">{done.ownerEmail}</dd></div>
            {done.ownerPassword && <div><dt className="inline text-slate-500">Contraseña: </dt><dd className="inline select-all font-bold">{done.ownerPassword}</dd></div>}
            <div><dt className="inline text-slate-500">Enlace del QR: </dt><dd className="inline break-all">{origin}/c/{done.qrCode}</dd></div>
          </dl>
          <Link href={`/admin/comercios/${done.shopId}`} className={`${btnCls} block text-center`}>Ver comercio</Link>
        </div>
      </Panel>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Panel title="Comercio">
        <div className="grid gap-3 sm:grid-cols-2">
          <L label="Nombre"><input className={inputCls} required minLength={2} value={f.name} onChange={set('name')} /></L>
          <L label="Identificador (opcional)" hint="Se genera del nombre si lo dejás vacío"><input className={inputCls} value={f.slug} onChange={set('slug')} placeholder="cafe-oviedo" /></L>
          <L label="Plan"><select className={inputCls} value={f.planId} onChange={set('planId')}><option value="">Sin plan</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></L>
          <L label="Días de prueba gratuita" hint="0 = queda pendiente de pago"><input className={inputCls} type="number" min={0} max={365} required value={f.trialDays} onChange={set('trialDays')} /></L>
          <L label="Sellos de la tarjeta inicial"><input className={inputCls} type="number" min={1} max={50} required value={f.totalStamps} onChange={set('totalStamps')} /></L>
        </div>
      </Panel>
      <Panel title="Dueño del comercio">
        <div className="grid gap-3 sm:grid-cols-2">
          <L label="Nombre"><input className={inputCls} required value={f.ownerName} onChange={set('ownerName')} /></L>
          <L label="Email"><input className={inputCls} type="email" required value={f.ownerEmail} onChange={set('ownerEmail')} autoComplete="off" /></L>
          <L label="Contraseña (opcional)" hint="Si la dejás vacía se genera una segura"><input className={inputCls} type="text" minLength={8} value={f.ownerPassword} onChange={set('ownerPassword')} autoComplete="off" /></L>
        </div>
      </Panel>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <button className={btnCls} disabled={busy}>{busy ? 'Creando…' : 'Crear comercio'}</button>
    </form>
  );
}
