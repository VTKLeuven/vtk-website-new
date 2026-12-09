import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_BASE_PATH, needsStudyConfirmation } from '@vtk/auth';
import { canonicalWwwRedirectUrl } from '@/lib/canonicalHost';
import { googleLinkGateEnabled } from '@/lib/google/config';
import { getGateUser, getSession } from '@vtk/auth/server';
import {
  AUTHORIZATION_PREVIEW_COOKIE,
  AUTHORIZATION_PREVIEW_READ_ONLY,
  blocksAuthorizationPreviewMutation,
} from '@/lib/authorization-preview-constants';

// RFC 8414 par. 3.1 schuift het well-known-segment tussen host en pad. Die vorm
// valt buiten de catch-all van `app/api/auth/[...all]`, dus rewriten we hem naar
// het endpoint dat de plugin al bedient; zo blijft er één handler. De
// OIDC-variant zit al onder basePath en heeft dit niet nodig.
const RFC8414_METADATA_PATH = '/.well-known/oauth-authorization-server';
const RFC9728_METADATA_PATH = '/.well-known/oauth-protected-resource';

const LOCALES = ['nl', 'en'] as const;
const DEFAULT_LOCALE = 'nl';

function protectTicketResponse(response: NextResponse, pathname: string): NextResponse {
  const localizedPath = pathname.replace(/^\/(?:nl|en)(?=\/|$)/, '');
  const isOrderPage = localizedPath.startsWith('/tickets/bestelling/');
  const isAccountPage = localizedPath === '/account';

  if (isOrderPage || isAccountPage) {
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    response.headers.set('Pragma', 'no-cache');
    response.headers.set('Expires', '0');
    response.headers.set('Referrer-Policy', 'no-referrer');
  }

  return response;
}

// A request is a short-link request when its host is a short-link host. By
// convention that is any host whose first label is "on", so it works in every
// environment without configuration: on.vtk.be (prod), on.main-dev.vtk.be
// (dev), etc. Set SHORTLINK_HOST to a comma-separated list to override the
// convention with an exact allowlist instead.
function isShortlinkHost(host: string): boolean {
  const configured = process.env.SHORTLINK_HOST?.trim();
  if (configured) {
    return configured
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
      .includes(host);
  }
  return host.split('.')[0] === 'on';
}

// Where the bare short-link host (no slug) should land: the main site for this
// environment, derived by stripping the leading "on." label so it always
// matches the current host (on.main-dev.vtk.be -> https://main-dev.vtk.be).
function mainSiteUrl(host: string): string {
  return `https://${host.replace(/^on\./, '')}`;
}

/**
 * Onboarding/studiebevestiging-gate.
 *
 * Deze redirect leeft BEWUST in de proxy en niet in `[locale]/layout.tsx`. Een
 * `redirect()` vanuit een gedeelde layout tijdens een client-side (RSC) navigatie
 * zet de App Router-cache in een oneindige refetch-lus: na login redirect de
 * server-action naar `/`, de layout van `/` redirect naar `/studie-bevestigen`,
 * en de router blijft dat pagina-segment herophalen (~1/s) zonder ooit te
 * settelen. Next waarschuwt hier expliciet voor (auth-checks horen niet in
 * layouts, want die her-renderen niet op navigatie). Een redirect op de
 * netwerkgrens is daarentegen een gewone 307 die de router netjes volgt.
 *
 * Draait op de Node.js-runtime (de default voor proxy in Next 16), dus
 * `getSession` (Prisma) werkt hier.
 *
 * @returns een redirect-response wanneer de gate moet ingrijpen, anders `null`.
 */
/** Hoe lang "ik heb nog geen account" de koppelgate stilhoudt. */
const GOOGLE_LINK_DEFER_MS = 7 * 24 * 60 * 60 * 1000;

async function gateRedirect(request: NextRequest, internalPath: string): Promise<NextResponse | null> {
  // Prefetch-requests niet gaten: Next prefetcht elke <Link>, en een prefetch
  // omleiden naar de gate-pagina laat de router die redirect volgen in een lus.
  // De echte navigatie (zonder deze header) wordt wel gegated.
  if (request.headers.get('next-router-prefetch') === '1') return null;

  const [, locale, segment] = internalPath.split('/');

  // Goedkope short-circuit: geen sessie -> anoniem -> geen gate. `getGateUser`
  // geeft zonder geldige sessiecookie snel `null` terug.
  //
  // Bewust `getGateUser` en niet `getSession`: de gate kijkt enkel naar het
  // profiel, terwijl `getSession` daarbovenop posten, rollen en permissies
  // oplost. Die join draaide hier op élk verzoek én nog eens tijdens de render,
  // want de twee lagen delen hun cache niet (zie de toelichting bij
  // `getGateUser` in packages/auth/src/server/session.ts).
  const user = await getGateUser(request.headers);
  if (!user) return null;

  const enPrefix = locale === 'en' ? '/en' : '';

  // Pagina's die altijd leesbaar moeten zijn, zelfs tijdens onboarding of studiebevestiging
  // (zoals de privacyverklaring waar het onboardingformulier zelf naar linkt).
  // Uitschrijven ook: wie op de knop in een mail klikt, moet daar uitkomen, ook
  // wanneer zijn studie nog bevestigd moet worden.
  if (segment === 'privacy' || segment === 'cookies' || segment === 'uitschrijven') {
    return null;
  }

  // 1. Onboarding: profiel nog niet ingevuld -> eerst dat afwerken.
  // In development staat deze gate uit: ontwikkelaars horen niet geblokkeerd te worden.
  if (process.env.NODE_ENV === 'production' && !user.onboarded) {
    if (segment !== 'onboarding') {
      return NextResponse.redirect(new URL(`${enPrefix}/onboarding`, request.url));
    }
    return null;
  }

  // 2. Studiebevestiging: bij elk nieuw academiejaar declareert het lid opnieuw
  //    wat het studeert (vervangt het jaarlijkse cursusdienst-signaal en houdt
  //    de mailinglijsten beperkt tot wie effectief nog studeert). Bewust het
  //    academiejaar en niet het werkingsjaar: de gate gaat open wanneer de
  //    bevestigingsronde opent (21 september), niet op 15 juli, want in juli
  //    duidt iedereen nog zijn oude jaar aan. Zie
  //    packages/auth/src/lib/workingYear.ts voor de drie grenzen.
  //
  //    In development staat deze gate uit: wie lokaal schermen test hoort niet
  //    omgeleid te worden naar "Klopt je studie nog?".
  if (process.env.NODE_ENV === 'production' && needsStudyConfirmation(user)) {
    if (segment !== 'studie-bevestigen') {
      return NextResponse.redirect(new URL(`${enPrefix}/studie-bevestigen`, request.url));
    }
    return null;
  }

  // 3. VTK-account koppelen: wie dit werkingsjaar in een post of werkgroep zit,
  //    hoort zijn @vtk.be-account te koppelen. Zonder die koppeling weet de
  //    groepsadressen-sync geen adres en valt het lid stil uit elke lijst.
  //
  //    De hele Google-koppeling is optioneel en deze gate staat standaard uit
  //    (`googleLinkGateEnabled`). Zou ze aanstaan zonder ingestelde koppeling,
  //    dan kreeg elk praesidiumlid een scherm met een knop die niets doet en
  //    klikte iedereen "ik heb nog geen account".
  //
  //    Er is bewust een ontsnapping (`googleLinkDeferredAt`, gezet door de
  //    knop "ik heb nog geen account"): wie nog geen account heeft, kan niets
  //    doen aan wat de gate vraagt, en een gate die zo iemand van de hele site
  //    houdt is een storing. De gate komt na de uitsteltermijn gewoon terug.
  if (
    !user.googleLinked &&
    user.hasGroups &&
    segment !== 'koppel-vtk-account' &&
    // Als laatste gecheckt: dit leest de instellingen (een minuut gecachet), en
    // die moeite is nutteloos voor iemand die toch niet gegate wordt.
    (await googleLinkGateEnabled())
  ) {
    const deferred = user.googleLinkDeferredAt;
    const stillDeferred =
      deferred !== null && Date.now() - Date.parse(deferred) < GOOGLE_LINK_DEFER_MS;
    if (!stillDeferred) {
      return NextResponse.redirect(new URL(`${enPrefix}/koppel-vtk-account`, request.url));
    }
  }

  return null;
}

// Rewrite (not redirect) paths without a locale prefix to /nl internally so
// Dutch URLs stay clean (no /nl prefix in the address bar) while English URLs
// live under /en/*.
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Authorization preview is deliberately read-only. Block every mutation at
  // the network boundary, including Server Actions and API routes. The single
  // stop endpoint is the escape hatch that clears the HttpOnly cookie.
  const previewMutation = blocksAuthorizationPreviewMutation(
    request.cookies.has(AUTHORIZATION_PREVIEW_COOKIE),
    request.method,
    pathname,
  );
  if (previewMutation && (await getSession(request.headers))?.user.isSuperAdmin) {
    // Een server action krijgt platte tekst: Next maakt van een `text/plain`
    // met een foutstatus een `Error` met die tekst, en het vangnet
    // (`lib/unsentSave.ts`) maakt daar een rode toast van en laat het formulier
    // staan. Met JSON gooide Next een algemene fout en verving de error
    // boundary het scherm. Het content-type moet exact `text/plain` zijn.
    if (request.headers.has('next-action')) {
      return new NextResponse(AUTHORIZATION_PREVIEW_READ_ONLY, {
        status: 403,
        headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' },
      });
    }
    return NextResponse.json(
      { error: AUTHORIZATION_PREVIEW_READ_ONLY },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  // API routes need the preview mutation guard above, but never locale
  // rewriting or the profile-completion gate below.
  if (pathname.startsWith('/api/')) return NextResponse.next();

  const host = (request.headers.get('host') ?? '').split(':')[0].toLowerCase();
  if (isShortlinkHost(host)) {
    const slug = pathname.replace(/^\/+/, '').split('/')[0];
    // Bare host with no slug -> send visitors to the main site.
    if (!slug) {
      return NextResponse.redirect(new URL(mainSiteUrl(host)));
    }
    const url = request.nextUrl.clone();
    url.pathname = `/api/go/${encodeURIComponent(slug)}`;
    url.search = '';
    return NextResponse.rewrite(url);
  }

  const canonicalRedirect = canonicalWwwRedirectUrl({
    host,
    method: request.method,
    pathname,
    search,
  });
  if (canonicalRedirect) {
    return NextResponse.redirect(canonicalRedirect, 308);
  }

  // TIJDELIJK, weg te halen rond 20 september 2026: dit ene formulier draait nog
  // op de oude site (old.vtk.be) en moet nog even blijven werken. Staat hier
  // vóór de locale-rewrite en vóór de gate, anders belandt een ingelogd lid dat
  // nog moet onboarden op /onboarding in plaats van op het formulier. Een 307 en
  // geen 308: een permanente redirect blijft in de browser hangen ook nadat dit
  // eruit is.
  if (
    pathname === '/form/index/13424' ||
    pathname === '/nl/form/index/13424' ||
    pathname === '/en/form/index/13424'
  ) {
    const locale = pathname.startsWith('/en/') ? 'en' : 'nl';
    return NextResponse.redirect(`https://old.vtk.be/${locale}/form/index/13424${search}`, 307);
  }

  // RFC 8414-vorm van de discovery-metadata (zie RFC8414_METADATA_PATH).
  if (pathname === `${RFC8414_METADATA_PATH}${AUTH_BASE_PATH}`) {
    const url = request.nextUrl.clone();
    url.pathname = `${AUTH_BASE_PATH}${RFC8414_METADATA_PATH}`;
    return NextResponse.rewrite(url);
  }

  // RFC 9728 Protected Resource Metadata voor /api/mcp (niet herschrijven naar /[locale]).
  if (pathname === RFC9728_METADATA_PATH || pathname === `${RFC9728_METADATA_PATH}/api/mcp`) {
    return NextResponse.next();
  }

  // De scanner en Linktree hebben elk hun eigen full-screen route group en
  // mogen dus niet naar `[locale]` herschreven worden (daar zit de site-header).
  if (
    pathname === '/scan' ||
    pathname.startsWith('/scan/') ||
    pathname === '/links' ||
    pathname === '/links/' ||
    // De hero-voorbeelden in /admin/home. Ze staan bewust buiten `[locale]` zodat
    // er geen sitekop en geen adminnavigatie omheen komt; ze dragen hun taal zelf
    // in het pad (/hero-preview/<locale>/<design>).
    pathname.startsWith('/hero-preview/')
  ) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-pathname', `/${DEFAULT_LOCALE}${pathname}`);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const segments = pathname.split('/');
  const first = segments[1];

  // Expose the resolved, locale-prefixed path to server components. Request
  // headers are the supported channel for passing proxy -> app data (see
  // proxy.md).
  const internalPath =
    first && (LOCALES as readonly string[]).includes(first)
      ? pathname
      : `/${DEFAULT_LOCALE}${pathname === '/' ? '' : pathname}`;

  // Onboarding/studiebevestiging-gate op de netwerkgrens (zie gateRedirect).
  const gate = await gateRedirect(request, internalPath);
  if (gate) return gate;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-pathname', internalPath);

  if (first && (LOCALES as readonly string[]).includes(first)) {
    return protectTicketResponse(NextResponse.next({ request: { headers: requestHeaders } }), pathname);
  }

  const url = request.nextUrl.clone();
  url.pathname = internalPath;
  url.search = search;
  return protectTicketResponse(NextResponse.rewrite(url, { request: { headers: requestHeaders } }), pathname);
}

export const config = {
  matcher: [
    // API routes participate only in the read-only preview guard.
    '/api/:path*',
    // Exclude Next internals, API routes, static assets.
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)',
    // Bovenstaande sluit elk pad met een punt erin uit (statische assets), dus
    // ook /.well-known/*. Deze entry haalt enkel de OAuth-metadata terug binnen.
    // Moet een letterlijke string zijn: Next leest de matcher bij build-time,
    // dus AUTH_BASE_PATH kan hier niet geïnterpoleerd worden.
    '/.well-known/oauth-authorization-server/:path*',
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/:path*',
  ],
};
