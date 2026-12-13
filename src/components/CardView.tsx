export function readableOn(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? '#111827' : '#ffffff';
}

type Props = { title: string; subtitle?: string; primary: string; secondary: string; total: number; stamps: number; logoUrl?: string | null; imageUrl?: string | null; footer?: string; pulseIndex?: number };

/** Tarjeta de fidelidad con la identidad del comercio. Los sellos cambian de estado al completarse. */
export default function CardView({ title, subtitle, primary, secondary, total, stamps, logoUrl, imageUrl, footer, pulseIndex }: Props) {
  const fg = readableOn(primary);
  const cols = total <= 5 ? total : total <= 10 ? 5 : total <= 12 ? 6 : 8;
  return (
    <div className="relative overflow-hidden rounded-3xl p-5 shadow-lg" style={{ background: primary, color: fg }}>
      {imageUrl && <><img src={imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" /><div className="absolute inset-0" style={{ background: primary, opacity: 0.8 }} /></>}
      <div className="relative">
        <div className="flex items-center gap-3">
          {logoUrl && <img src={logoUrl} alt="" className="h-11 w-11 rounded-xl bg-white object-contain p-1" />}
          <div className="min-w-0"><p className="truncate text-lg font-bold leading-tight">{title}</p>{subtitle && <p className="truncate text-sm opacity-80">{subtitle}</p>}</div>
          <p className="ml-auto text-2xl font-extrabold tabular-nums">{stamps}<span className="text-base font-semibold opacity-70">/{total}</span></p>
        </div>
        <div className="mt-5 grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} role="img" aria-label={`${stamps} de ${total} sellos`}>
          {Array.from({ length: total }, (_, i) => (
            <div key={i} className={`flex aspect-square items-center justify-center rounded-full border-2 text-sm font-bold transition ${i === pulseIndex ? 'stamp-pop' : ''}`}
              style={i < stamps ? { background: secondary, borderColor: secondary, color: readableOn(secondary) } : { borderColor: fg, opacity: 0.45 }}>
              {i < stamps ? '✓' : ''}
            </div>
          ))}
        </div>
        {footer && <p className="mt-4 text-xs opacity-80">{footer}</p>}
      </div>
    </div>
  );
}
