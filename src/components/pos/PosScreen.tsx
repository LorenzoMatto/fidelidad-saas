'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PosCard } from '@/lib/stamp-service';
import CardView from '@/components/CardView';
import { inputCls } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';
import Scanner from './Scanner';

type Recent = { created_at: string; type: 'STAMP' | 'REDEEM'; customer: string; n: number | null; staff: string | null; detail: string };
type Loaded = { card: PosCard; method: 'QR' | 'MANUAL'; token?: string; used: { STAMP: boolean; REDEEM: boolean } };
type Res = { ok: boolean; status: number; data: any };

const uuid = () => (globalThis.crypto?.randomUUID?.() ?? `k-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')}`);
async function call(url: string, body: unknown): Promise<Res> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); // si falla la red, lanza (y se reintenta con la misma clave)
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}

export default function PosScreen({ initialRecent }: { initialRecent: Recent[] }) {
  const [scanning, setScanning] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [recent, setRecent] = useState(initialRecent);
  const keys = useRef(new Map<string, string>());

  const refreshRecent = useCallback(async () => {
    try { const r = await fetch('/api/panel/pos/recent', { cache: 'no-store' }); if (r.ok) setRecent((await r.json()).recent); } catch { /* se actualiza en la próxima operación */ }
  }, []);
  useEffect(() => { if (!confirm) return; const t = setTimeout(() => setConfirm(null), 4000); return () => clearTimeout(t); }, [confirm]);

  async function identify(body: { token: string } | { query: string }) {
    setBusy(true); setNotice(null); setConfirm(null);
    try {
      const r = await call('/api/panel/pos/identify', body);
      if (!r.ok) { setNotice({ ok: false, text: r.data.message ?? 'No se pudo identificar al cliente' }); return; }
      setLoaded({ card: r.data.card, method: r.data.method, token: 'token' in body ? body.token : undefined, used: r.data.tokenUsed });
    } catch { setNotice({ ok: false, text: 'Sin conexión. Reintentá en un momento.' }); } finally { setBusy(false); }
  }
  function onScanned(text: string) {
    setScanning(false);
    const t = text.trim();
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(t)) { setNotice({ ok: false, text: 'Ese QR no es una tarjeta de cliente. ¿Es el QR del local? Pedile al cliente que abra su tarjeta y toque «Mostrar mi QR».' }); return; }
    identify({ token: t });
  }

  async function act(sig: string, run: (key: string) => Promise<Res>, onOk: (d: any) => void) {
    if (!loaded) return;
    const key = keys.current.get(sig) ?? uuid(); keys.current.set(sig, key);
    setBusy(true); setNotice(null);
    try {
      const r = await run(key);
      keys.current.delete(sig); // la operación ya tiene resultado definitivo: la próxima es una intención nueva
      if (!r.ok) { setNotice({ ok: false, text: r.data.message ?? 'No se pudo completar la operación' }); if (r.status === 404 || r.status === 403) setLoaded(null); return; }
      onOk(r.data); refreshRecent();
    } catch { setNotice({ ok: false, text: 'Sin conexión. Tocá de nuevo para reintentar: no se va a duplicar.' }); } finally { setBusy(false); }
  }
  const stamp = (delta: 1 | 2) => act(`stamp:${loaded!.card.cardId}:${delta}`,
    (key) => call('/api/panel/pos/stamp', { cardId: loaded!.card.cardId, delta, idempotencyKey: key, token: loaded!.token }),
    (d) => { setLoaded((l) => l && { ...l, card: d.card, used: { ...l.used, STAMP: l.used.STAMP || !!l.token } });
      setNotice({ ok: true, text: d.duplicate ? 'Ese sello ya estaba registrado (no se duplicó).' : `✓ +${delta} sello${delta === 1 ? '' : 's'} para ${d.card.customerName}` }); });
  const redeem = (rewardId: string, name: string) => { setConfirm(null); return act(`redeem:${loaded!.card.cardId}:${rewardId}`,
    () => call('/api/panel/pos/redeem', { cardId: loaded!.card.cardId, rewardId, token: loaded!.token }),
    (d) => { setLoaded((l) => l && { ...l, card: d.card, used: { ...l.used, REDEEM: l.used.REDEEM || !!l.token } });
      setNotice({ ok: true, text: `🎁 Canje registrado: ${name}${d.reset ? '. La tarjeta se reinició para un nuevo ciclo.' : ''}` }); }); };

  const c = loaded?.card;
  const stampLocked = !!loaded && loaded.method === 'QR' && loaded.used.STAMP;
  const redeemLocked = !!loaded && loaded.method === 'QR' && loaded.used.REDEEM;
  const btn = 'rounded-2xl px-4 py-4 text-base font-bold disabled:opacity-40';

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">Caja</h1>

      {notice && <p role={notice.ok ? 'status' : 'alert'} className={`rounded-2xl p-4 text-sm font-medium ${notice.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{notice.text}</p>}

      {scanning ? (
        <div className="space-y-3">
          <Scanner onText={onScanned} onError={(m) => { setScanning(false); setNotice({ ok: false, text: m }); }} />
          <button className={`${btn} w-full bg-white ring-1 ring-stone-300`} onClick={() => setScanning(false)}>Cancelar</button>
        </div>
      ) : (
        <div className="space-y-3">
          <button className={`${btn} w-full bg-teal-700 text-white hover:bg-teal-600`} disabled={busy} onClick={() => { setLoaded(null); setNotice(null); setScanning(true); }}>
            📷 Escanear QR del cliente
          </button>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim().length >= 3) identify({ query: manual.trim() }); }}>
            <input className={inputCls} placeholder="Ingreso manual: teléfono o código de tarjeta" value={manual} onChange={(e) => setManual(e.target.value)} inputMode="text" autoComplete="off" />
            <button className="shrink-0 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || manual.trim().length < 3}>Buscar</button>
          </form>
          <p className="text-xs text-slate-500">El ingreso manual no verifica que el cliente esté presente y queda registrado como «manual».</p>
        </div>
      )}

      {c && !scanning && (
        <section className="space-y-3" aria-label="Cliente identificado">
          <CardView title={c.displayName} subtitle={`${c.customerName} · ${c.phoneHint}`} primary={c.primary} secondary={c.secondary} total={c.total} stamps={Math.min(c.stamps, c.total)} logoUrl={c.logoUrl} />
          {loaded?.method === 'MANUAL' && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Identificado manualmente: esta operación quedará marcada como «manual».</p>}
          {c.blockReason && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{c.blockReason}</p>}

          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
            <p className="mb-3 font-semibold">Sumar sellos</p>
            <div className="grid grid-cols-2 gap-3">
              {([1, 2] as const).map((d) => (
                <button key={d} className={`${btn} bg-teal-700 text-white hover:bg-teal-600`} disabled={busy || !c.canStamp || c.remaining < d || stampLocked} onClick={() => stamp(d)}>+{d} sello{d === 1 ? '' : 's'}</button>
              ))}
            </div>
            {stampLocked && <p className="mt-3 text-xs text-slate-600">Este QR ya se usó para sumar. Para otro sello, pedile al cliente el QR nuevo y escanealo de nuevo.</p>}
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
            <p className="mb-3 font-semibold">Premios</p>
            {c.rewards.length === 0 ? <p className="text-sm text-slate-500">Este comercio no tiene premios activos.</p> : (
              <ul className="divide-y divide-stone-100">
                {c.rewards.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0"><p className="font-medium">{r.name}</p><p className="text-xs text-slate-500">{r.stampsRequired} sellos</p></div>
                    {r.state === 'available' ? (
                      confirm === r.id
                        ? <button className="shrink-0 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-40" disabled={busy || redeemLocked} onClick={() => redeem(r.id, r.name)}>Confirmar canje</button>
                        : <button className="shrink-0 rounded-xl bg-emerald-100 px-4 py-3 text-sm font-bold text-emerald-800 disabled:opacity-40" disabled={busy || redeemLocked || !!c.blockReason?.startsWith('Cliente bloqueado') || !!c.blockReason?.startsWith('El comercio')} onClick={() => setConfirm(r.id)}>Canjear</button>
                    ) : r.state === 'redeemed' ? <span className="rounded-full bg-stone-200 px-3 py-1 text-xs font-semibold text-slate-600">Canjeado</span>
                      : <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-slate-500">Faltan {r.stampsRequired - c.stamps}</span>}
                  </li>))}
              </ul>
            )}
            {redeemLocked && <p className="mt-2 text-xs text-slate-600">Este QR ya se usó para canjear. Pedile el QR nuevo para otro canje.</p>}
          </div>
          <button className="w-full text-sm font-medium text-slate-500 underline" onClick={() => { setLoaded(null); setNotice(null); setManual(''); }}>Atender a otro cliente</button>
        </section>
      )}

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200" aria-label="Últimos movimientos">
        <h2 className="mb-2 font-semibold">Últimos movimientos del local</h2>
        {recent.length === 0 ? <p className="text-sm text-slate-500">Todavía no hay movimientos.</p> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {recent.map((r, i) => (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span><b>{r.customer}</b> {r.type === 'STAMP' ? `+${r.n} sello${r.n === 1 ? '' : 's'}${r.detail === 'MANUAL' ? ' (manual)' : ''}` : `canjeó ${r.detail}`}{r.staff ? <span className="text-slate-500"> · {r.staff}</span> : null}</span>
                <span className="shrink-0 text-xs text-slate-500">{fmtDateTime(r.created_at)}</span>
              </li>))}
          </ul>
        )}
      </section>
    </div>
  );
}
