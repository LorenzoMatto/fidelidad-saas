'use client';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useRef, useState } from 'react';

type Tok = { token: string; exp: number };
const RENEW_BEFORE_S = 25;

/** QR dinámico del cliente: se renueva solo antes de vencer y después de cada sello o canje. */
export default function QrPanel({ cardId, publicCode, color, refreshKey }: { cardId: string; publicCode: string; color: string; refreshKey: string }) {
  const [open, setOpen] = useState(false);
  const [tok, setTok] = useState<Tok | null>(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const fetching = useRef(false);

  const load = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const r = await fetch(`/api/me/cards/${cardId}/qr`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.message ?? 'No se pudo generar el QR'); setTok(null); return; }
      setErr(''); setTok({ token: d.token, exp: new Date(d.expiresAt).getTime() });
    } catch { setErr('Sin conexión. Reintentando…'); } finally { fetching.current = false; }
  }, [cardId]);

  useEffect(() => { if (open) load(); }, [open, refreshKey, load]); // QR nuevo tras cada sello o canje
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => {
      if (!tok) { if (err) load(); return; }
      const s = Math.round((tok.exp - Date.now()) / 1000);
      setLeft(Math.max(0, s));
      if (s <= RENEW_BEFORE_S && document.visibilityState === 'visible') load();
    }, 1000);
    return () => clearInterval(id);
  }, [open, tok, err, load]);

  if (!open) return (
    <button onClick={() => setOpen(true)} className="w-full rounded-2xl px-4 py-4 text-base font-bold text-white shadow-md transition active:scale-[.99]" style={{ background: color }}>
      Mostrar mi QR para sumar sellos
    </button>
  );
  return (
    <section className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200" aria-label="Mi QR">
      <p className="text-sm font-semibold">Mostrá este QR en caja</p>
      <div className="mx-auto mt-3 w-fit rounded-2xl bg-white p-3 ring-1 ring-slate-200">
        {tok ? <QRCodeSVG value={tok.token} size={256} level="L" marginSize={2} bgColor="#ffffff" fgColor="#000000" title="Código QR de tu tarjeta" />
          : <div className="flex h-[256px] w-[256px] items-center justify-center text-sm text-slate-500">{err || 'Generando…'}</div>}
      </div>
      {err && tok === null ? <p role="alert" className="mt-2 text-sm text-red-600">{err}</p> : tok && <p className="mt-2 text-xs text-slate-500">Se renueva solo · válido {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>}
      <p className="mt-1 text-xs text-slate-500">Cada QR sirve una vez para sumar y una para canjear. Subí el brillo de la pantalla si cuesta leerlo.</p>
      <p className="mt-2 text-xs text-slate-400">Código de tarjeta: <span className="select-all font-mono">{publicCode}</span></p>
      <button onClick={() => { setOpen(false); setTok(null); }} className="mt-3 text-sm font-medium text-slate-500 underline">Ocultar</button>
    </section>
  );
}
