'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { inputCls } from '@/components/ui';

type Plan = { id?: string; name: string; pricePyg: number; maxCustomers: number | null; maxCashiers: number | null; maxPrograms: number | null; graceDays: number; active: boolean };
const empty: Plan = { name: '', pricePyg: 0, maxCustomers: null, maxCashiers: null, maxPrograms: null, graceDays: 7, active: true };
const L = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>{children}</label>;

export default function PlanForm({ plan }: { plan?: Plan }) {
  const router = useRouter();
  const [p, setP] = useState<Plan>(plan ?? empty);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const num = (k: 'pricePyg' | 'maxCustomers' | 'maxCashiers' | 'maxPrograms' | 'graceDays') => ({
    className: inputCls, type: 'number', min: 0, value: p[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => setP({ ...p, [k]: e.target.value === '' ? null : Number(e.target.value) }),
  });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await post(plan?.id ? `/api/admin/plans/${plan.id}` : '/api/admin/plans', { ...p, maxCustomers: p.maxCustomers ?? '', maxCashiers: p.maxCashiers ?? '', maxPrograms: p.maxPrograms ?? '' });
      setMsg({ ok: true, text: 'Guardado.' }); if (!plan) setP(empty); router.refresh();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <L label="Nombre"><input className={inputCls} required minLength={2} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></L>
      <L label="Precio mensual (Gs.)"><input {...num('pricePyg')} required /></L>
      <L label="Máx. clientes"><input {...num('maxCustomers')} placeholder="Ilimitado" /></L>
      <L label="Máx. cajeros"><input {...num('maxCashiers')} placeholder="Ilimitado" /></L>
      <L label="Máx. programas"><input {...num('maxPrograms')} placeholder="Ilimitado" /></L>
      <L label="Días de gracia tras vencer"><input {...num('graceDays')} required max={90} /></L>
      <label className="flex items-center gap-2 pt-5 text-sm"><input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} /> Disponible para asignar</label>
      <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-3">
        <button disabled={busy} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{plan ? 'Guardar cambios' : 'Crear plan'}</button>
        {msg && <span role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</span>}
      </div>
    </form>
  );
}
