/** Defensa CSRF para mutaciones de la API: solo se aceptan desde el mismo origen. */
export function isSameOrigin(a: { origin: string | null; host: string | null; secFetchSite: string | null }): boolean {
  if (a.origin) {
    try { return !!a.host && new URL(a.origin).host === a.host; } catch { return false; }
  }
  return a.secFetchSite === 'same-origin' || a.secFetchSite === 'none';
}
