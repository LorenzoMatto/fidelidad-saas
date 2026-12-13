'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { Panel } from '@/components/admin/bits';

export default function QrActions({ url, version }: { url: string; version: number }) {
  const router = useRouter(); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  async function copy() { try { await navigator.clipboard.writeText(url); setMsg('Enlace copiado.'); } catch { setErr('No se pudo copiar. Seleccioná el enlace manualmente.'); } }
  async function regen() {
    if (!window.confirm('¿Generar un QR nuevo? El QR impreso actual dejará de funcionar y tendrás que reemplazarlo en el local. Las tarjetas de tus clientes no se pierden.')) return;
    setErr(''); setMsg('');
    try { await post('/api/panel/qr/regenerate', {}); setMsg('QR regenerado. Descargá e imprimí el nuevo.'); router.refresh(); } catch (e: any) { setErr(e.message); }
  }
  return (
    <Panel title="Gestión">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={copy} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-stone-300 hover:bg-stone-50">Copiar enlace</button>
        <button onClick={regen} className="rounded-xl bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100">Regenerar QR</button>
        <span className="text-xs text-slate-500">Versión {version}</span>
      </div>
      {msg && <p role="status" className="mt-2 text-sm text-emerald-700">{msg}</p>}
      {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
    </Panel>
  );
}
