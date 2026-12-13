'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import CardView from '@/components/CardView';
import ImageField from '@/components/ImageField';
import { inputCls } from '@/components/ui';
import { Panel } from '@/components/admin/bits';

type P = { name: string; displayName: string; primaryColor: string; secondaryColor: string; description: string; welcomeText: string; terms: string; totalStamps: number; revealRewards: boolean; minMinutesBetweenStamps: number; maxStampsPerDay: number; logoUrl: string; cardImageUrl: string };
type R = { id?: string; name: string; description: string; redeemConditions: string; stampsRequired: number; imageUrl: string; active: boolean };
const L = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>);
const btn = 'rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-600 disabled:opacity-50';
type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <span role="status" className={`text-sm ${m.ok ? 'text-emerald-700' : 'text-red-600'}`}>{m.text}</span> : null);

export default function ProgramEditor({ program, rewards }: { program: P; rewards: R[] }) {
  const router = useRouter();
  const [p, setP] = useState(program);
  const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const set = <K extends keyof P>(k: K, v: P[K]) => setP((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { await post('/api/panel/program', p); setMsg({ ok: true, text: 'Cambios guardados.' }); router.refresh(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  const visible = p.revealRewards ? rewards.filter((r) => r.active) : [];
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <form onSubmit={save} className="space-y-4 lg:order-1">
          <Panel title="Identidad de la tarjeta">
            <div className="grid gap-3 sm:grid-cols-2">
              <L label="Nombre del programa"><input className={inputCls} required minLength={2} maxLength={80} value={p.name} onChange={(e) => set('name', e.target.value)} /></L>
              <L label="Nombre del establecimiento"><input className={inputCls} required minLength={2} maxLength={80} value={p.displayName} onChange={(e) => set('displayName', e.target.value)} /></L>
              <L label="Color principal"><input type="color" className="h-12 w-full cursor-pointer rounded-xl border border-slate-300 bg-white p-1" value={p.primaryColor} onChange={(e) => set('primaryColor', e.target.value)} /></L>
              <L label="Color secundario (sellos)"><input type="color" className="h-12 w-full cursor-pointer rounded-xl border border-slate-300 bg-white p-1" value={p.secondaryColor} onChange={(e) => set('secondaryColor', e.target.value)} /></L>
              <ImageField label="Logo" value={p.logoUrl} onChange={(u) => set('logoUrl', u)} />
              <ImageField label="Imagen de fondo de la tarjeta" value={p.cardImageUrl} onChange={(u) => set('cardImageUrl', u)} />
            </div>
          </Panel>
          <Panel title="Reglas y textos">
            <div className="grid gap-3">
              <L label="Cantidad de sellos de la tarjeta" hint="Los premios no pueden pedir más sellos que este número."><input type="number" min={1} max={50} className={`${inputCls} max-w-32`} value={p.totalStamps} onChange={(e) => set('totalStamps', Number(e.target.value))} /></L>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={p.revealRewards} onChange={(e) => set('revealRewards', e.target.checked)} /><span><b>Mostrar los premios desde el principio.</b> Si lo desmarcás, cada premio aparece cuando el cliente alcanza sus sellos.</span></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <L label="Minutos entre sellos de un mismo cliente" hint="Evita sellos repetidos en una misma visita. 0 = sin espera."><input type="number" min={0} max={1440} className={inputCls} value={p.minMinutesBetweenStamps} onChange={(e) => set('minMinutesBetweenStamps', Number(e.target.value))} /></L>
                <L label="Máximo de sellos por cliente cada 24 h"><input type="number" min={1} max={100} className={inputCls} value={p.maxStampsPerDay} onChange={(e) => set('maxStampsPerDay', Number(e.target.value))} /></L>
              </div>
              <L label="Descripción del programa"><textarea className={inputCls} rows={2} maxLength={500} value={p.description} onChange={(e) => set('description', e.target.value)} /></L>
              <L label="Texto de bienvenida"><textarea className={inputCls} rows={2} maxLength={300} value={p.welcomeText} onChange={(e) => set('welcomeText', e.target.value)} /></L>
              <L label="Condiciones de participación"><textarea className={inputCls} rows={3} maxLength={2000} value={p.terms} onChange={(e) => set('terms', e.target.value)} /></L>
            </div>
          </Panel>
          <div className="flex items-center gap-3"><button disabled={busy} className={btn}>{busy ? 'Guardando…' : 'Guardar cambios'}</button><Note m={msg} /></div>
        </form>
        <div className="lg:sticky lg:top-4 lg:order-2 lg:self-start">
          <p className="mb-2 text-sm font-medium text-slate-600">Así la ve tu cliente</p>
          <CardView title={p.displayName || 'Tu comercio'} subtitle="Nombre del cliente" primary={p.primaryColor} secondary={p.secondaryColor} total={Math.max(1, Math.min(50, p.totalStamps || 1))} stamps={Math.min(3, p.totalStamps || 0)} logoUrl={p.logoUrl} imageUrl={p.cardImageUrl} />
          {p.welcomeText && <p className="mt-3 rounded-xl bg-white p-3 text-sm text-slate-600 ring-1 ring-stone-200">{p.welcomeText}</p>}
          <p className="mt-3 text-xs text-slate-500">{p.revealRewards ? `Premios visibles: ${visible.map((r) => `${r.stampsRequired} → ${r.name}`).join(' · ') || 'ninguno'}` : 'Los premios se revelan al alcanzar los sellos.'}</p>
        </div>
      </div>
      <Panel title="Premios">
        <div className="space-y-4">
          {rewards.map((r) => <RewardForm key={r.id} reward={r} total={p.totalStamps} />)}
          <div className="rounded-2xl border border-dashed border-stone-300 p-4"><p className="mb-3 text-sm font-semibold">Nuevo premio</p><RewardForm reward={{ name: '', description: '', redeemConditions: '', stampsRequired: Math.min(p.totalStamps, 5), imageUrl: '', active: true }} total={p.totalStamps} isNew /></div>
        </div>
      </Panel>
    </div>
  );
}

function RewardForm({ reward, total, isNew }: { reward: R; total: number; isNew?: boolean }) {
  const router = useRouter();
  const [r, setR] = useState(reward); const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const set = <K extends keyof R>(k: K, v: R[K]) => setR((x) => ({ ...x, [k]: v }));
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await post(r.id ? `/api/panel/rewards/${r.id}` : '/api/panel/rewards', r);
      setMsg({ ok: true, text: isNew ? 'Premio creado.' : 'Guardado.' });
      if (isNew) setR(reward);
      router.refresh();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} className={`grid gap-3 sm:grid-cols-2 ${isNew ? '' : 'rounded-2xl bg-stone-50 p-4'} ${!isNew && !r.active ? 'opacity-70' : ''}`}>
      <L label="Nombre del premio"><input className={inputCls} required minLength={2} maxLength={80} value={r.name} onChange={(e) => set('name', e.target.value)} /></L>
      <L label={`Sellos requeridos (1 a ${total})`}><input type="number" min={1} max={total} className={inputCls} value={r.stampsRequired} onChange={(e) => set('stampsRequired', Number(e.target.value))} /></L>
      <L label="Descripción"><input className={inputCls} maxLength={300} value={r.description} onChange={(e) => set('description', e.target.value)} /></L>
      <L label="Condiciones de canje"><input className={inputCls} maxLength={300} value={r.redeemConditions} onChange={(e) => set('redeemConditions', e.target.value)} placeholder="Ej.: válido de lunes a viernes" /></L>
      <ImageField label="Imagen (opcional)" value={r.imageUrl} onChange={(u) => set('imageUrl', u)} />
      <div className="flex flex-col justify-between gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.active} onChange={(e) => set('active', e.target.checked)} /> Premio activo</label>
        <div className="flex items-center gap-3"><button disabled={busy} className={btn}>{isNew ? 'Agregar premio' : 'Guardar'}</button><Note m={msg} /></div>
      </div>
    </form>
  );
}
