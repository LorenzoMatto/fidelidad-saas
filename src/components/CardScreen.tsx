'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { CardViewData, RewardView } from '@/lib/customer-queries';
import { fmtDateTime } from '@/lib/format';
import CardView from './CardView';
import InstallTip from './InstallTip';
import QrPanel from './QrPanel';

const POLL_MS = 4000;

export default function CardScreen({ initial }: { initial: CardViewData }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [toast, setToast] = useState<string | null>(null);
  const [pulse, setPulse] = useState<number | undefined>();
  const prev = useRef(initial); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Actualización en vivo: si el cajero suma un sello, la tarjeta cambia sola (sin recargar).
  useEffect(() => {
    let stop = false;
    async function tick() {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch(`/api/me/cards/${initial.id}`, { cache: 'no-store' });
        if (r.status === 401) { router.replace('/ingresar'); return; }
        if (!r.ok || stop) return;
        const n: CardViewData = await r.json();
        const p = prev.current;
        if (n.stamps > p.stamps) {
          setPulse(n.stamps - 1);
          const fresh = n.rewards.filter((x) => x.state === 'available' && !p.rewards.some((y) => y.id === x.id && y.state === 'available'));
          setToast(fresh.length ? `🎉 ¡Desbloqueaste: ${fresh.map((x) => x.name).join(', ')}!` : `+${n.stamps - p.stamps} sello${n.stamps - p.stamps === 1 ? '' : 's'}`);
          clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), 6000);
        }
        prev.current = n; setV(n);
      } catch { /* sin conexión: se reintenta en el próximo ciclo */ }
    }
    const id = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { stop = true; clearInterval(id); clearTimeout(timer.current); document.removeEventListener('visibilitychange', tick); };
  }, [initial.id, router]);

  const missing = v.nextGoal ? Math.max(0, v.nextGoal - v.stamps) : 0;
  const pct = v.nextGoal ? Math.min(100, Math.round((v.stamps / v.nextGoal) * 100)) : 100;
  const hasInfo = v.program.description || v.program.welcomeText || v.program.terms;

  async function shareWhatsApp() {
    const link = `${window.location.origin}/cuenta/${v.id}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(`Mi tarjeta de ${v.program.displayName}: ${link}`)}`, '_blank', 'noopener');
  }

  return (
    <div className="space-y-4">
      <Link href="/cuenta" className="text-sm text-slate-500 hover:underline">← Mis tarjetas</Link>
      {toast && <div role="status" className="toast-in sticky top-16 z-10 rounded-2xl bg-slate-900 px-4 py-3 text-center text-sm font-semibold text-white shadow-lg">{toast}</div>}
      {v.status === 'BLOCKED' && <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">Tu tarjeta en este comercio está bloqueada. Consultá en el local. Tus sellos se conservan.</p>}
      {v.status !== 'BLOCKED' && !v.shop.writable && <p role="status" className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-800">Este comercio no está entregando sellos por el momento. Tus sellos y premios se conservan.</p>}

      <CardView title={v.program.displayName} subtitle={v.program.name} primary={v.program.primary} secondary={v.program.secondary} total={v.total}
        stamps={Math.min(v.stamps, v.total)} logoUrl={v.program.logoUrl} imageUrl={v.program.imageUrl} pulseIndex={pulse} />

      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        {v.nextGoal ? (<>
          <p className="text-sm">Te faltan <b>{missing}</b> sello{missing === 1 ? '' : 's'} para tu próximo premio</p>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: v.program.primary }} />
          </div>
        </>) : <p className="text-sm font-medium">{v.rewards.length ? '¡Completaste todos los objetivos de esta tarjeta!' : 'Seguí sumando sellos en cada visita.'}</p>}
      </div>

      {v.status === 'ACTIVE' && v.shop.writable && <QrPanel cardId={v.id} publicCode={v.publicCode} color={v.program.primary} refreshKey={`${v.stamps}:${v.redeemedCount}`} />}

      <section className="space-y-3" aria-label="Premios">
        <h2 className="font-bold">Premios</h2>
        {v.rewards.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-slate-600 ring-1 ring-slate-200">Este comercio todavía no configuró premios.</p>}
        {v.rewards.map((r) => <Reward key={r.id} r={r} color={v.program.primary} />)}
      </section>

      {hasInfo && (
        <details className="rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
          <summary className="cursor-pointer font-semibold">Sobre el programa y condiciones</summary>
          <div className="mt-3 space-y-2 text-slate-600">
            {v.program.welcomeText && <p>{v.program.welcomeText}</p>}
            {v.program.description && <p>{v.program.description}</p>}
            {v.program.terms && <p className="whitespace-pre-line text-xs">{v.program.terms}</p>}
          </div>
        </details>
      )}

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" aria-label="Historial">
        <h2 className="mb-2 font-bold">Historial</h2>
        {v.movements.length === 0 && v.redemptions.length === 0 ? <p className="text-sm text-slate-500">Todavía no tenés movimientos. ¡Tu primer sello te espera!</p> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {[...v.movements.map((m) => ({ at: m.at, text: m.reset ? 'Tarjeta reiniciada: ¡empezás un nuevo ciclo!' : `${m.delta > 0 ? '+' : ''}${m.delta} sello${Math.abs(m.delta) === 1 ? '' : 's'}`, kind: m.reset ? 'reset' : 'stamp' })),
              ...v.redemptions.map((r) => ({ at: r.at, text: `Canjeaste: ${r.reward}`, kind: 'redeem' }))]
              .sort((a, b) => b.at.localeCompare(a.at)).map((e, i) => (
                <li key={i} className="flex justify-between gap-3 py-2"><span className={e.kind === 'stamp' ? '' : 'font-semibold'}>{e.kind === 'redeem' ? '🎁 ' : e.kind === 'reset' ? '🔄 ' : ''}{e.text}</span><span className="shrink-0 text-xs text-slate-500">{fmtDateTime(e.at)}</span></li>))}
          </ul>
        )}
      </section>

      <InstallTip />
      <button onClick={shareWhatsApp} className="w-full rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">Guardar enlace en WhatsApp</button>
    </div>
  );
}

function Reward({ r, color }: { r: RewardView; color: string }) {
  if (r.state === 'available') return (
    <div className="reward-glow overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-50 to-white p-4 ring-2 ring-emerald-400">
      <div className="flex items-start gap-3">
        {r.imageUrl ? <img src={r.imageUrl} alt="" className="h-16 w-16 rounded-xl object-cover" /> : <span aria-hidden className="text-4xl">🎁</span>}
        <div className="min-w-0 flex-1">
          <span className="inline-block rounded-full bg-emerald-500 px-2.5 py-0.5 text-xs font-bold text-white">¡Desbloqueado!</span>
          <p className="mt-1 text-lg font-bold leading-tight">{r.name}</p>
          {r.description && <p className="text-sm text-slate-600">{r.description}</p>}
          <p className="mt-2 text-sm font-medium text-emerald-800">Mostrá esta pantalla en caja para canjearlo.</p>
          {r.conditions && <p className="mt-1 text-xs text-slate-500">{r.conditions}</p>}
        </div>
      </div>
    </div>
  );
  if (r.state === 'redeemed') return (
    <div className="flex items-center gap-3 rounded-2xl bg-slate-100 p-4 text-slate-500">
      <span aria-hidden className="text-2xl grayscale">🎁</span><div className="flex-1"><p className="font-semibold line-through">{r.name}</p><p className="text-xs">{r.stampsRequired} sellos</p></div>
      <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold">Canjeado</span>
    </div>
  );
  const hidden = r.state === 'hidden';
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <span aria-hidden className="text-2xl opacity-60">{hidden ? '❓' : '🔒'}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{hidden ? 'Premio sorpresa' : r.name}</p>
        <p className="text-xs text-slate-500">{hidden ? `Se revela a los ${r.stampsRequired} sellos` : `A los ${r.stampsRequired} sellos`}{r.description && !hidden ? ` · ${r.description}` : ''}</p>
      </div>
      <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: `${color}1a`, color }}>Faltan {r.remaining}</span>
    </div>
  );
}
