/**
 * @author Witse Panneels
 * @date 2026-06-25
 *
 * auth types and basic helper functions
 * Safe to use in browser and server components :))
 */
import type { NextRequest } from 'next/server';
import type { Permission } from './lib/permissions';

export { splitFullName, fullName, nameParts, type NameParts } from './lib/names';
export { isSafeRedirectUrl, sanitizeNextUrl } from './redirect';
export { PERMISSIONS, isPermission, permissionCodes, type Permission } from './lib/permissions';
export {
  currentWorkingYear,
  workingYearOf,
  currentStudyYear,
  studyConfirmationYear,
  needsStudyConfirmation,
  studyConfirmationStart,
  FIRST_WORKING_YEAR,
} from './lib/workingYear';
export {
  SCOPES,
  SCOPE_CODES,
  DEFAULT_SCOPE_CODES,
  MCP_SCOPES,
  MCP_REGISTRATION_SCOPES,
  isMcpScope,
  describeScope,
  isSensitiveScope,
  type Scope,
  type ScopeDefinition,
} from './lib/scopes';
export { getMcpResourceUrl } from './lib/mcpResource';
export {
  CLAIMS,
  CLAIM_NAMES,
  claimsForScope,
  type ClaimDefinition,
  type ClaimDestination,
  type ClaimSource,
} from './lib/claims';
export { transform, TRANSFORMER_NAMES, type TransformerName, type TransformerArgs } from './lib/transformers';
export {
  ACCESS_SUFFIX,
  MAX_PERMISSIONS_PER_CLIENT,
  RESERVED_NAMESPACES,
  accessCodeFor,
  checkCode,
  checkNamespace,
  type CodeProblem,
} from './lib/clientPermissionCodes';

/**
 * Staat hier en niet in `auth.ts` omdat de proxy hem nodig heeft en die
 * `auth.ts` niet mag importeren (trekt Prisma de proxy-bundle in). De
 * OAuth-issuer is `BETTER_AUTH_URL` + dit pad: wijzigen breekt elke
 * geregistreerde client.
 */
export const AUTH_BASE_PATH = '/api/auth/better';

/**
 * Hoe de sessiecookie eruitziet: met `Secure` en over subdomeinen gedeeld, of
 * een gewone cookie voor één host.
 *
 * Een productiebuild draait op liv en dev achter HTTPS op vtk.be, en daar
 * blijft alles zoals het was. Maar dezelfde build draait ook lokaal in een
 * container om iets na te kijken, en wie die opent over Tailscale
 * (`http://apollo:3000`), kon wel aanmelden en werd op elke beveiligde pagina
 * terug naar de login gestuurd: een browser bewaart een `__Secure-`-cookie
 * enkel over HTTPS of op localhost, en de cookie kreeg het domein van
 * `BETTER_AUTH_URL` (localhost) mee. Wijst `BETTER_AUTH_URL` naar een
 * `http://`-adres, dan is er geen HTTPS, en dan krijgt de build de cookie van
 * `next dev`. Zonder `BETTER_AUTH_URL` blijft een productiebuild veilig.
 */
export function authCookieMode(env: {
  readonly NODE_ENV?: string;
  readonly BETTER_AUTH_URL?: string;
}): { secure: boolean; trustedOrigins: string[] } {
  const devOrigins = ['http://localhost:3000', 'http://localhost:3001'];
  if (env.NODE_ENV !== 'production') return { secure: false, trustedOrigins: devOrigins };
  const url = (env.BETTER_AUTH_URL ?? '').trim().replace(/^["']|["']$/g, '');
  if (/^http:\/\//i.test(url)) {
    let origin: string | null = null;
    try {
      origin = new URL(url).origin;
    } catch {
      origin = null;
    }
    return { secure: false, trustedOrigins: [...new Set([...(origin ? [origin] : []), ...devOrigins])] };
  }
  return { secure: true, trustedOrigins: ['https://*.vtk.be', 'https://vtk.be'] };
}

/**
 * Het pad waarop KU Leuven ons na de login terugstuurt.
 *
 * Dit was het pad van de `genericOAuth`-plugin. Better Auth 1.7 bedient elke
 * provider vanaf de gedeelde core-route `/callback/<provider>` en registreert
 * dit pad niet meer, maar de URI staat zo bij ICTS geregistreerd en die
 * registratie wijzigen kost een aanvraag per omgeving (dev en prod zijn aparte
 * configs). We houden ze dus vast: `logins/kul.ts` pint de `redirect_uri`
 * hierop en `apiHandlers/apiHandler.ts` geeft een callback op dit pad door aan
 * de core-route. Stuur je het nieuwe pad mee, dan weigert Shibboleth de
 * autorisatie met `InvalidRedirectionURI`, nog voor het loginformulier.
 *
 * Het providerdeel spiegelt `KUL_PROVIDER_ID` in `logins/kul.ts`; het staat
 * hier los omdat dit bestand niets van de server mag binnentrekken.
 */
export const KUL_CALLBACK_PATH = `${AUTH_BASE_PATH}/oauth2/callback/kuleuven`;

/**
 * Eigenaar van elke OAuth-client. Vast, want clients zijn van VTK en niet van
 * de beheerder die ze toevallig aanmaakte; zie `clientReference` in auth.ts.
 */
export const OAUTH_CLIENT_OWNER = 'vtk';

/** */
export type Locale = 'NL' | 'EN';
export type AuthGroupRole = 'MEMBER' | 'LEAD';
/** Spiegelt `GroupType` in het schema; los getypeerd zodat @vtk/auth geen Prisma-types lekt. */
export type AuthGroupType = 'PRAESIDIUM' | 'WERKGROEP' | 'JAARWERKING';

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  avatarKey: string | null;
  locale: Locale;
  isSuperAdmin: boolean;
  /** `false` until the member completes the onboarding profile. */
  onboarded: boolean;
  /**
   * Academiejaar waarin het studieprofiel laatst bevestigd werd, of `null`.
   * Bewust de ruwe waarde en geen `studyConfirmed`-boolean: welk academiejaar
   * "nu" is, hangt af van de cutover-logica in de app (`lib/workingYear.ts`),
   * die hier niet thuishoort.
   */
  studyConfirmedYear: number | null;
  /** Alleen deze status opent de jaarlijkse studiebevestigingsgate. */
  isStudent: boolean;
  /**
   * Heeft dit lid zijn `@vtk.be`-account gekoppeld? Praesidium- en
   * werkgroepleden moeten dat; de gate in `apps/web/proxy.ts` gebruikt dit
   * samen met `groups`.
   */
  googleLinked: boolean;
  /**
   * Wanneer het lid de koppeling uitstelde omdat het nog geen account heeft
   * (ISO-string), of `null`. De gate laat hem dan even met rust.
   */
  googleLinkDeferredAt: string | null;
};

export type AuthGroup = {
  id: string;
  code: string;
  slug: string;
  nameNl: string;
  nameEn: string;
  role: AuthGroupRole;
  /**
   * Praesidiumpost, werkgroep of jaarwerking. De submodules tonen die apart
   * (een werkgroep of jaarwerking is geen post), en `deriveMemberRequester` in de uitleendienst
   * leidde dit voordien server-side opnieuw af uit de DB terwijl de UI ze op
   * één hoop gooide.
   */
  type: AuthGroupType;
};

// ==============================
// Sessions
// ==============================

export type SessionPayload = {
  token: string;
  expiresAt: string;
  user: AuthUser;
  groups: AuthGroup[];
  permissions: string[];
  /**
   * Rol-id's van de gebruiker voor het huidige werkingsjaar (direct toegewezen
   * plus via posten, zelfde resolutie als `permissions`). Gebruikt voor checks
   * die aan een specifieke rol hangen, zoals paginabewerking (PageEditorRole).
   */
  roleIds: string[];
};

export function hasPermission(
  session: SessionPayload | null | undefined,
  code: Permission,
  options?: { groupId?: string }
): boolean {
  if (!session) return false;
  if (session.user.isSuperAdmin) return true;
  if (!session.permissions.includes(code)) return false;
  if (options?.groupId) {
    return session.groups.some((g) => g.id === options.groupId);
  }
  return true;
}

export function hasAnyPermission(session: SessionPayload | null | undefined, permissions: Permission[]): boolean {
  return permissions.some((permission) => hasPermission(session, permission));
}

export function hasAllPermissions(session: SessionPayload | null | undefined, permissions: Permission[]): boolean {
  return permissions.every((permission) => hasPermission(session, permission));
}

export function isMemberOfGroup(session: SessionPayload | null | undefined, groupCode: string): boolean {
  if (!session) return false;
  return session.groups.some((g) => g.code === groupCode);
}

// ==============================
// Error types
// ==============================

export type AuthErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'INACTIVE_USER'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'PASSWORD_TOO_SHORT'
  | 'REMOTE_AUTH_UNAVAILABLE';

export class AuthError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message = code
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

// ==============================
// Api endpoints
// ==============================
export type RouteContext = {
  params: Promise<{
    all?: string[];
  }>;
};

export type RouteHandler = (request: NextRequest, context: RouteContext) => Promise<Response> | Response;

export type ApiHandlers = {
  GET: RouteHandler;
  POST: RouteHandler;
  PATCH: RouteHandler;
  PUT: RouteHandler;
  DELETE: RouteHandler;
};
