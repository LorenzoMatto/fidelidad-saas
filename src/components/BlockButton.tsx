'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from './api-client';

export default function BlockButton({ cardId, blocked, name }: { cardId: string; blocked: boolean; name: string }) {
  const router = useRouter(); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function go() {
    if (!blocked && !window.confirm(`¿Bloquear a ${name}? No recibirá sellos ni canjes. Su historial se conserva.`)) return;
    setBusy(true); setErr('');
    try { await post(`/api/panel/customers/${cardId}`, { op: blocked ? 'unblock' : 'block' }); router.refresh(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (<div><button disabled={busy} onClick={go} className={`rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${blocked ? 'bg-emerald-600 text-white' : 'bg-red-50 text-red-700 ring-1 ring-red-200'}`}>{blocked ? 'Desbloquear cliente' : 'Bloquear cliente'}</button>{err && <p role="alert" className="mt-1 text-xs text-red-600">{err}</p>}</div>);
}
