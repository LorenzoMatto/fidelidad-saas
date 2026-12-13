'use client';
import { useEffect, useRef } from 'react';

function friendly(e: any): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'La cámara solo funciona con HTTPS. Usá el ingreso manual o abrí la página con https.';
  const n = e?.name ?? '';
  if (n === 'NotAllowedError' || /permission/i.test(String(e))) return 'No diste permiso a la cámara. Habilitala en el navegador o usá el ingreso manual.';
  if (n === 'NotFoundError' || /no camera|requested device not found/i.test(String(e))) return 'No se encontró una cámara en este dispositivo. Usá el ingreso manual.';
  return 'No se pudo abrir la cámara. Usá el ingreso manual.';
}

export default function Scanner({ onText, onError }: { onText: (t: string) => void; onError: (m: string) => void }) {
  const handled = useRef(false);
  useEffect(() => {
    let scanner: any; let cancelled = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode'); // solo se carga en el navegador
        if (cancelled) return;
        scanner = new Html5Qrcode('pos-qr-region', { verbose: false });
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: (w: number, h: number) => { const s = Math.floor(Math.min(w, h) * 0.8); return { width: s, height: s }; } },
          (text: string) => { if (handled.current) return; handled.current = true; onText(text); },
          () => {},
        );
      } catch (e) { if (!cancelled) onError(friendly(e)); }
    })();
    return () => {
      cancelled = true;
      if (scanner) Promise.resolve(scanner.isScanning ? scanner.stop() : null).then(() => scanner.clear()).catch(() => {});
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div id="pos-qr-region" className="mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-2xl bg-black" />;
}
