'use client';
import { useEffect, useState } from 'react';

export default function InstallTip() {
  const [os, setOs] = useState<'ios' | 'android' | null>(null);
  useEffect(() => {
    try { if (localStorage.getItem('a2hs') === '1') return; } catch {}
    const standalone = (navigator as any).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    if (standalone) return;
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) setOs('ios'); else if (/Android/.test(ua)) setOs('android');
  }, []);
  if (!os) return null;
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
      <span aria-hidden className="text-xl">📲</span>
      <div className="flex-1">
        <p className="font-semibold">Tené tu tarjeta a un toque</p>
        <p className="mt-0.5 text-slate-600">{os === 'ios' ? 'En Safari tocá el botón Compartir y elegí «Agregar a pantalla de inicio».' : 'Tocá el menú ⋮ del navegador y elegí «Agregar a pantalla de inicio».'}</p>
      </div>
      <button className="text-slate-400 hover:text-slate-600" aria-label="Cerrar aviso" onClick={() => { try { localStorage.setItem('a2hs', '1'); } catch {} setOs(null); }}>✕</button>
    </div>
  );
}
