import QRCode from 'qrcode';
import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { currentQr, programWithRewards } from '@/lib/shop-queries';
import { appOrigin } from '@/lib/origin';
import { readableOn } from '@/components/CardView';
import PrintButton from '@/components/panel/PrintButton';

export default async function Imprimir({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const sp = await searchParams;
  const a = await requirePanel(['OWNER']);
  const [qr, prog] = await withContext(getPool(), a.ctx, async (c) => [await currentQr(c), await programWithRewards(c)] as const);
  if (!qr || !prog) return <p>No hay QR activo.</p>;
  const mostrador = sp.f === 'mostrador';
  const url = `${await appOrigin()}/c/${qr.code}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  const { program: p, rewards } = prog;
  const top = rewards.filter((r: any) => r.active).slice(-1)[0];
  return (
    <div>
      <style>{`@page { size: ${mostrador ? 'A6' : 'A4'}; margin: 0; } @media print { body { background: #fff !important; } }`}</style>
      <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
        <PrintButton /><span className="text-sm text-slate-500">En el cuadro de impresión elegí tamaño {mostrador ? 'A6' : 'A4'} y sin márgenes.</span>
      </div>
      <div className={`mx-auto flex flex-col items-center justify-between text-center shadow-lg print:shadow-none ${mostrador ? 'aspect-[105/148] w-full max-w-[420px] p-6 print:max-w-none print:w-screen print:h-screen' : 'aspect-[210/297] w-full max-w-[640px] p-12 print:max-w-none print:w-screen print:h-screen'}`}
        style={{ background: p.primary_color, color: readableOn(p.primary_color) }}>
        <div>
          {p.logo_url && <img src={p.logo_url} alt="" className={`mx-auto mb-3 rounded-2xl bg-white object-contain p-2 ${mostrador ? 'h-16 w-16' : 'h-28 w-28'}`} />}
          <h1 className={`font-extrabold leading-tight ${mostrador ? 'text-2xl' : 'text-5xl'}`}>{p.display_name}</h1>
          <p className={`mt-2 opacity-90 ${mostrador ? 'text-sm' : 'text-2xl'}`}>{p.name}</p>
        </div>
        <div className="rounded-3xl bg-white p-3 text-black" style={{ width: mostrador ? '70%' : '62%' }} dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label="Código QR" />
        <div>
          <p className={`font-bold ${mostrador ? 'text-lg' : 'text-4xl'}`}>Escaneá y sumá sellos</p>
          <p className={`mt-1 opacity-90 ${mostrador ? 'text-xs' : 'text-xl'}`}>Juntá {p.total_stamps} sellos{top ? ` y ganá: ${top.name}` : ''}</p>
          <p className={`mt-2 opacity-70 ${mostrador ? 'text-[10px]' : 'text-base'}`}>Abrí la cámara de tu celular y apuntá al código. No necesitás instalar nada.</p>
        </div>
      </div>
    </div>
  );
}
