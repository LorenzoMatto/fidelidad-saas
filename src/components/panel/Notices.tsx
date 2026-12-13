'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { fmtDateTime } from '@/lib/format';

type N = { id: string; type: string; body: string; read: boolean; created_at: string };
export default function Notices({ items }: { items: N[] }) {
  const router = useRouter(); const [busy, setBusy] = useState(false);
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return null;
  return (
    <section aria-label="Avisos" className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <div className="mb-2 flex items-center justify-between gap-3"><h2 className="font-semibold text-amber-900">Avisos</h2>
        <button disabled={busy} className="text-sm font-medium text-amber-900 underline disabled:opacity-50" onClick={async () => { setBusy(true); try { await post('/api/panel/notifications', {}); router.refresh(); } finally { setBusy(false); } }}>Marcar como leídos</button></div>
      <ul className="space-y-2 text-sm text-amber-900">{unread.map((n) => <li key={n.id}>{n.body} <span className="text-xs opacity-70">· {fmtDateTime(n.created_at)}</span></li>)}</ul>
    </section>
  );
}
