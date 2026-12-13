'use client';
import { useState } from 'react';

export default function ImageField({ label, value, onChange }: { label: string; value: string; onChange: (url: string) => void }) {
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 512 * 1024) return setErr('La imagen supera los 500 KB.');
    setBusy(true); setErr('');
    try {
      const fd = new FormData(); fd.append('file', f);
      const r = await fetch('/api/panel/assets', { method: 'POST', body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message ?? 'No se pudo subir la imagen');
      onChange(d.url);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" className="h-14 w-14 rounded-xl border border-slate-200 bg-white object-contain" /> : <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">Sin imagen</div>}
        <label className="cursor-pointer rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium hover:bg-slate-200">{busy ? 'Subiendo…' : 'Elegir'}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pick} disabled={busy} /></label>
        {value && <button type="button" className="text-sm text-slate-500 underline" onClick={() => onChange('')}>Quitar</button>}
      </div>
      <p className="mt-1 text-xs text-slate-500">PNG, JPG o WebP, hasta 500 KB.</p>
      {err && <p role="alert" className="mt-1 text-xs text-red-600">{err}</p>}
    </div>
  );
}
