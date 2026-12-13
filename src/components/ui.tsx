export const inputCls = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200';
export const btnCls = 'w-full rounded-xl bg-slate-900 px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-slate-700 disabled:opacity-50';
export function Shell({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 px-4 py-8 sm:max-w-lg">
      {title && <h1 className="text-2xl font-bold tracking-tight">{title}</h1>}
      {children}
    </main>
  );
}
export const Card = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">{children}</div>
);
