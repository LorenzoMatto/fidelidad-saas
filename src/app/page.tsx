import Link from 'next/link';
import { Shell, Card } from '@/components/ui';

export default function Home() {
  return (
    <Shell title="Fidelidad">
      <Card>
        <p className="mb-4 text-slate-600">Plataforma de tarjetas de fidelización digitales para comercios.</p>
        <Link href="/staff/login" className="font-semibold underline">Acceso para comercios y administración</Link>
      </Card>
      <Card>
        <p className="mb-3 text-slate-600">¿Sos cliente? Ingresá para ver tus tarjetas y sellos.</p>
        <Link href="/ingresar" className="font-semibold underline">Ya tengo cuenta</Link>
      </Card>
      <p className="text-center text-sm text-slate-500">Para crear tu cuenta, escaneá el QR de un comercio.</p>
    </Shell>
  );
}
