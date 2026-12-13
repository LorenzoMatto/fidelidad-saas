import Link from 'next/link';
import QRCode from 'qrcode';
import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { currentQr } from '@/lib/shop-queries';
import { appOrigin } from '@/lib/origin';
import { Panel } from '@/components/admin/bits';
import QrActions from '@/components/panel/QrActions';

export default async function QrPage() {
  const a = await requirePanel(['OWNER']);
  const qr = await withContext(getPool(), a.ctx, currentQr);
  if (!qr) return <p className="text-slate-600">Tu comercio no tiene un QR activo. Generá uno nuevo.</p>;
  const url = `${await appOrigin()}/c/${qr.code}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  const btn = 'rounded-xl bg-teal-700 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-teal-600';
  const alt = 'rounded-xl bg-white px-4 py-2.5 text-center text-sm font-semibold text-slate-800 ring-1 ring-stone-300 hover:bg-stone-50';
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Código QR del local</h1>
      <div className="grid gap-5 md:grid-cols-[320px_1fr]">
        <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-stone-200" dangerouslySetInnerHTML={{ __html: svg }} aria-label="Código QR del comercio" role="img" />
        <div className="space-y-4">
          <Panel title="Cómo funciona">
            <p className="text-sm text-slate-600">Tus clientes escanean este código con la cámara del celular para registrarse y ver su tarjeta. <b>El QR solo identifica tu comercio: no entrega sellos.</b> Los sellos los sumás vos desde la caja.</p>
            <p className="mt-3 break-all rounded-lg bg-stone-50 p-2 font-mono text-xs">{url}</p>
          </Panel>
          <Panel title="Descargar e imprimir">
            <div className="grid gap-2 sm:grid-cols-2">
              <a className={btn} href="/api/panel/qr?format=png" download>Descargar PNG</a>
              <a className={btn} href="/api/panel/qr?format=svg" download>Descargar SVG</a>
              <Link className={alt} href="/panel/qr/imprimir?f=a4">Imprimir cartel (A4)</Link>
              <Link className={alt} href="/panel/qr/imprimir?f=mostrador">Imprimir para mostrador</Link>
            </div>
          </Panel>
          <QrActions url={url} version={qr.version} />
        </div>
      </div>
    </div>
  );
}
