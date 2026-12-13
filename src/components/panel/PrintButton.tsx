'use client';
export default function PrintButton() {
  return <button onClick={() => window.print()} className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-600">Imprimir</button>;
}
