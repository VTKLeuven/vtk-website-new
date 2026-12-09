/**
 * Leidt `www.<domein>` om naar het canonieke domein uit `VTK_MAIN_URL` of
 * `BETTER_AUTH_URL` (bijv. `www.vtk.be` -> `vtk.be`).
 *
 * `www.vtk.be` hangt achter Cloudflare terwijl de site zelf op het kale domein
 * draait. Zonder redirect krijgen gasten host-gebonden cookies op `www.` terwijl
 * betaal- en retour-URL's naar het kale domein wijzen, en deelt iedereen op
 * `www.` een handvol Cloudflare-IP's.
 *
 * Enkel op `GET` en `HEAD`: een redirect op `POST` (zoals een al open tabblad
 * dat nog afrekent) zou de body kwijtspelen of fetch-verzoeken breken.
 */
export function canonicalWwwRedirectUrl({
  host,
  method,
  pathname,
  search,
  canonicalUrl = process.env.VTK_MAIN_URL ?? process.env.BETTER_AUTH_URL,
}: {
  host: string;
  method: string;
  pathname: string;
  search: string;
  canonicalUrl?: string | null;
}): URL | null {
  const upperMethod = method.toUpperCase();
  if (upperMethod !== 'GET' && upperMethod !== 'HEAD') return null;

  const trimmedCanonical = canonicalUrl?.trim();
  if (!trimmedCanonical) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmedCanonical);
  } catch {
    return null;
  }

  const canonicalHost = parsed.hostname.toLowerCase();
  if (!canonicalHost || canonicalHost.startsWith('www.')) return null;

  const normalizedHost = host.split(':')[0]?.trim().toLowerCase() ?? '';
  if (normalizedHost !== `www.${canonicalHost}`) return null;

  const target = new URL(parsed.origin);
  target.pathname = pathname || '/';
  target.search = search;
  return target;
}
