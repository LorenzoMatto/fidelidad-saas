'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';

export default function SweepButton() {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run() {
    setBusy(true); setMsg(null);
    try {
      const r = await post('/api/admin/sweep', {});
      setMsg({ ok: true, text: `Listo: ${r.expired} pasaron a pendiente de pago, ${r.lapsed} a vencido, ${r.warned} avisos de vencimiento enviados.` });
      router.refresh();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button onClick={run} disabled={busy} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50">{busy ? 'Revisando…' : 'Revisar vencimientos ahora'}</button>
      {msg && <span role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</span>}
    </div>
  );
}
