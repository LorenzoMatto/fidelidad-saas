import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Fidelidad — tus tarjetas de sellos', short_name: 'Fidelidad', start_url: '/cuenta', display: 'standalone',
    background_color: '#f8fafc', theme_color: '#0f172a', lang: 'es',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
