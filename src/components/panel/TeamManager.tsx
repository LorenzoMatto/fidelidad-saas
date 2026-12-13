'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { inputCls } from '@/components/ui';
import { Empty, Panel } from '@/components/admin/bits';

type M = { id: string; name: string; email: string; active: boolean };

export default function TeamManager({ members, limit, writable }: { members: M[]; limit: number | null; writable: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const activeCount = members.filter((m) => m.active).length;

  async function run(fn: () => Promise<any>, ok: (r: any) => string) {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setMsg({ ok: true, text: ok(r) }); router.refresh(); return r; } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => post('/api/panel/team', f), (r) => r.password ? `Cajero creado. Contraseña: ${r.password} (no se vuelve a mostrar). Email: ${r.email}` : 'Cajero creado.');
    if (r) setF({ name: '', email: '', password: '' });
  }
  const op = (m: M, body: Record<string, unknown>, ok: string, confirm?: string) => { if (confirm && !window.confirm(confirm)) return; run(() => post(`/api/panel/team/${m.id}`, body), (r) => r.password ? `${ok} Nueva contraseña: ${r.password} (no se vuelve a mostrar).` : ok); };
  const small = 'rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50';
  return (
    <div className="space-y-5">
      {msg && <p role="status" className={`break-words rounded-xl p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      <Panel title="Cajeros" action={<span className="text-sm text-slate-500">{activeCount} activo{activeCount === 1 ? '' : 's'}{limit ? ` de ${limit}` : ''}</span>}>
        {members.length === 0 ? <Empty>Todavía no tenés cajeros.</Empty> : (
          <ul className="divide-y divide-stone-100">{members.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="font-semibold">{m.name} {!m.active && <span className="ml-1 rounded-full bg-stone-200 px-2 py-0.5 text-xs">Inactivo</span>}</p><p className="text-xs text-slate-500">{m.email}</p></div>
              <div className="flex flex-wrap gap-2">
                {m.active
                  ? <button disabled={busy || !writable} className={`${small} bg-red-50 text-red-700`} onClick={() => op(m, { op: 'deactivate' }, 'Cajero desactivado.', `¿Desactivar a ${m.name}? Perderá el acceso de inmediato.`)}>Desactivar</button>
                  : <button disabled={busy || !writable} className={`${small} bg-emerald-600 text-white`} onClick={() => op(m, { op: 'activate' }, 'Cajero activado.')}>Activar</button>}
                <button disabled={busy || !writable} className={`${small} bg-stone-200 text-slate-800`} onClick={() => op(m, { op: 'reset_password' }, 'Contraseña restablecida y sesiones cerradas.', `¿Generar una contraseña nueva para ${m.name}?`)}>Nueva contraseña</button>
              </div>
            </li>))}</ul>)}
      </Panel>
      <Panel title="Agregar cajero">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
          <input className={inputCls} placeholder="Nombre" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className={inputCls} type="email" placeholder="Email" required autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <input className={inputCls} type="text" placeholder="Contraseña (opcional, mín. 8)" minLength={8} autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <button disabled={busy || !writable} className="rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-600 disabled:opacity-50">Crear cajero</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">Si dejás la contraseña vacía se genera una segura. Los cajeros pueden ver clientes y, en la próxima etapa, sumar sellos y canjear premios.</p>
      </Panel>
    </div>
  );
}
