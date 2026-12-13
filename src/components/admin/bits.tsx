import Link from 'next/link';
import { STATUS_LABEL, STATUS_STYLE } from '@/lib/format';

export const StatusBadge = ({ status }: { status: string }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[status] ?? 'bg-slate-100'}`}>{STATUS_LABEL[status] ?? status}</span>
);
export const Panel = ({ title, children, action }: { title?: string; children: React.ReactNode; action?: React.ReactNode }) => (
  <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
    {(title || action) && <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-semibold text-slate-900">{title}</h2>{action}</div>}
    {children}
  </section>
);
export const Stat = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
  <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
    <p className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">{value}</p>
    {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
  </div>
);
export const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sm text-slate-500">{children}</p>;

export function Pager({ base, page, total, size }: { base: string; page: number; total: number; size: number }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const href = (p: number) => `${base}${base.includes('?') ? '&' : '?'}page=${p}`;
  if (pages <= 1) return null;
  return (
    <nav className="mt-4 flex items-center justify-between text-sm">
      {page > 1 ? <Link className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200" href={href(page - 1)}>← Anterior</Link> : <span />}
      <span className="text-slate-500">Página {page} de {pages}</span>
      {page < pages ? <Link className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200" href={href(page + 1)}>Siguiente →</Link> : <span />}
    </nav>
  );
}

export function BarChart({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div>
      <div className="flex h-36 items-end gap-1" role="img" aria-label="Sellos entregados por día">
        {data.map((d) => (
          <div key={d.label} className="flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${d.value}`}>
            <div className="w-full rounded-t bg-indigo-500" style={{ height: `${Math.max(d.value ? 4 : 1, (d.value / max) * 100)}%`, opacity: d.value ? 1 : 0.25 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-slate-400">
        {data.map((d, i) => <span key={d.label} className="flex-1 text-center">{i % 2 === 0 ? d.label.slice(0, 2) : ''}</span>)}
      </div>
    </div>
  );
}
