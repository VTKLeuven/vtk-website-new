/**
 * KU Leuven SSO via OpenID Connect (OIDC).
 *
 * KU Leuven runs a Shibboleth OIDC OP at https://idp.kuleuven.be, which speaks
 * OIDC natively. We register this as a better-auth `genericOAuth` provider and
 * let better-auth handle the authorization-code + PKCE flow. A custom
 * `getUserInfo` always calls KU Leuven's userinfo endpoint because better-auth's
 * default skips it when the ID token already has `sub` and `email`; KU Leuven
 * can release client-specific attributes such as eduPersonOrgUnitDN only from
 * userinfo. ICTS onboards the client under the Authorization Code Flow with a
 * confidential (server-side) client secret; better-auth keeps that secret on
 * the backend and authenticates the token request with `client_secret_post`.
 *
 * Configuration comes entirely from env vars so the ICTS-provided client
 * credentials can be dropped in without code changes. When the required vars are
 * absent the provider is simply not registered (see `auth.ts`), so the app keeps
 * working with email/password only.
 *
 * Required env:
 *   KUL_OIDC_DISCOVERY_URL  https://idp.kuleuven.be/.well-known/openid-configuration
 *   KUL_OIDC_CLIENT_ID      the client_id / Entity ID ICTS registered (e.g. dev.vtk.be)
 *   KUL_OIDC_CLIENT_SECRET  delivered by ICTS in a separate mail; backend-only
 * Optional env:
 *   KUL_OIDC_REDIRECT_URI   override the default callback URL (handy in prod)
 *
 * Default callback URL (register this redirect URI with ICTS):
 *   <BETTER_AUTH_URL>/api/auth/better/oauth2/callback/kuleuven
 * Dat pad is geen afleiding meer maar een pin; zie `KUL_CALLBACK_PATH`.
 */

import { prisma } from "@vtk/db";

import { KUL_CALLBACK_PATH } from "../index";
import { firwStudentFromProfile, syncFirwStudent } from "./kul-firw";
import { resolveKulLink, type KulLinkLookups } from "./kul-link";
import {
  kulStatusFromThisLogin,
  kulStudentFromProfile,
  syncKulStudent,
} from "./kul-student";
import {
  getKulUserInfo,
  KUL_USERINFO_URL,
  wasKulUserInfoFetched,
} from "./kul-userinfo";

export const KUL_PROVIDER_ID = "kuleuven";
export const KUL_OIDC_ISSUER = "https://idp.kuleuven.be";
export const KUL_OIDC_AUTHORIZATION_URL =
  `${KUL_OIDC_ISSUER}/idp/profile/oidc/authorize`;
export const KUL_OIDC_TOKEN_URL =
  `${KUL_OIDC_ISSUER}/idp/profile/oidc/token`;

// KU Leuven releases claims under SAML-style names (displayName, givenName,
// surname). We also accept the standard OIDC spellings (name, given_name,
// family_name) so the mapping keeps working if KU Leuven ever changes them.
// The index signature lets us also read claims we don't name explicitly (uid,
// sub, ...) when scanning for the r-number.
type ProfileLike = {
  email?: string | null;
  preferred_username?: string;
  upn?: string;
  name?: string;
  displayName?: string;
  commonName?: string;
  given_name?: string;
  givenName?: string;
  family_name?: string;
  surname?: string;
  [claim: string]: unknown;
};

/** Best-effort email extraction from an OIDC profile, normalized lower-case. */
function profileEmail(profile: ProfileLike): string | undefined {
  const raw = profile.email ?? profile.preferred_username ?? profile.upn;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim().toLowerCase() : undefined;
}

function profileName(profile: ProfileLike): string {
  const full = profile.name ?? profile.displayName ?? profile.commonName;
  if (full) return full;
  const first = profile.given_name ?? profile.givenName;
  const last = profile.family_name ?? profile.surname;
  const parts = [first, last].filter(Boolean);
  return parts.length ? parts.join(" ") : (profileEmail(profile) ?? "KU Leuven user");
}

/**
 * KU Leuven student number (r-number), or `undefined` for staff (u-numbers) and
 * anyone without one.
 *
 * KU Leuven's `uid` attribute is the account name, which for students is `r`
 * followed by exactly 7 digits, and ICTS releases it as an OIDC claim (usually
 * `preferred_username`, sometimes `uid`). Rather than hard-code the claim name,
 * we scan every string claim for that distinctive shape, so the mapping keeps
 * working whichever claim carries it (and even picks it up from an
 * r-number-based email). Returned lower-case to match the onboarding format.
 */
function profileRNumber(profile: ProfileLike): string | undefined {
  for (const value of Object.values(profile)) {
    if (typeof value !== "string") continue;
    const match = value.match(/\b[rs]\d{7}\b/i);
    if (match) return match[0].toLowerCase();
  }
  return undefined;
}

/**
 * The KU Leuven account id better-auth stores for this login. Without a
 * `discoveryUrl` the generic provider keys accounts on `profile.id`, which
 * `getKulUserInfo` sets to the OIDC `sub`.
 */
function profileAccountId(profile: ProfileLike): string | undefined {
  const raw = profile.id ?? profile.sub;
  return typeof raw === "string" || typeof raw === "number" ? String(raw) : undefined;
}

/** Hangt er aan dit account nog een andere KU Leuven-login dan deze? */
async function hasOtherKulLogin(userId: string, accountId: string | undefined): Promise<boolean> {
  const count = await prisma.account.count({
    where: {
      userId,
      providerId: KUL_PROVIDER_ID,
      ...(accountId ? { NOT: { accountId } } : {}),
    },
  });
  return count > 0;
}

/** De databankkant van `resolveKulLink`; zie `kul-link.ts` voor de regels. */
const kulLinkLookups: KulLinkLookups = {
  async userIdForKulAccount(accountId) {
    const account = await prisma.account.findFirst({
      where: { providerId: KUL_PROVIDER_ID, accountId },
      select: { userId: true },
    });
    return account?.userId ?? null;
  },
  // Hoofdletterongevoelig: onboarding bewaart het r-nummer in kleine letters,
  // maar het gebruikersbeheer en de CSV-import deden dat lang niet. Een
  // `R0123456` van een beheerder liet de koppeling anders stil mislukken, en
  // KU Leuven maakte er een tweede account naast.
  userByRNumber: (rNumber) =>
    prisma.user.findFirst({
      where: { rNumber: { equals: rNumber, mode: "insensitive" } },
      select: { email: true },
    }),
  userByEmail: (email) =>
    prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerified: true },
    }),
};

/**
 * KU Leuven releases an OIDC `locale` claim as a lower-case BCP47 language tag
 * (e.g. "nl", "en", "nl-BE"). Our `User.locale` is a Prisma enum whose only
 * values are `NL` and `EN`, so the raw claim must be normalized. If we don't,
 * better-auth spreads the raw profile (`...userInfo`) into the create payload
 * and the claim survives, because `locale` is a declared additionalField that
 * `mapProfileToUser` otherwise leaves untouched; Prisma then rejects "nl" with
 * `Expected Locale` and the whole sign-up fails. Anything that clearly reads as
 * English maps to `EN`; everything else falls back to `NL` (the site default).
 */
function profileLocale(profile: ProfileLike): "NL" | "EN" {
  const raw = profile.locale;
  if (typeof raw === "string" && raw.trim().toLowerCase().startsWith("en")) {
    return "EN";
  }
  return "NL";
}

/** `true` when all required env vars for KU Leuven OIDC are present. */
export function isKulEnabled(): boolean {
  return Boolean(
    process.env.KUL_OIDC_DISCOVERY_URL &&
      process.env.KUL_OIDC_CLIENT_ID &&
      process.env.KUL_OIDC_CLIENT_SECRET
  );
}

/**
 * De redirect-URI die we naar KU Leuven sturen, of `undefined` wanneer er geen
 * `BETTER_AUTH_URL` is om ze absoluut te maken.
 *
 * Dit is bewust een pin en geen afleiding. Better Auth 1.7 verhuisde de
 * callback van `genericOAuth` naar de gedeelde core-route `/callback/<id>`, en
 * die URI staat niet bij ICTS geregistreerd; Shibboleth weigert ze met
 * `InvalidRedirectionURI`. `KUL_CALLBACK_PATH` houdt het geregistreerde pad
 * vast en `apiHandlers/apiHandler.ts` geeft dat pad door aan de core-route.
 *
 * Better Auth gebruikt deze waarde zowel voor de autorisatie-URL als voor de
 * token-call (`options.redirectURI || redirectURI`), dus beide kanten sturen
 * exact wat er geregistreerd staat.
 */
function kulRedirectUri(): string | undefined {
  if (process.env.KUL_OIDC_REDIRECT_URI) return process.env.KUL_OIDC_REDIRECT_URI;
  const base = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  return base ? `${base}${KUL_CALLBACK_PATH}` : undefined;
}

/**
 * Provider config for the better-auth `genericOAuth` plugin, or `null` when the
 * KU Leuven OIDC env vars are not configured.
 */
export function kulOAuthConfig() {
  if (!isKulEnabled()) return null;

  const redirectURI = kulRedirectUri();

  return {
    providerId: KUL_PROVIDER_ID,
    clientId: process.env.KUL_OIDC_CLIENT_ID!,
    clientSecret: process.env.KUL_OIDC_CLIENT_SECRET!,
    // Deze waarden komen uit KU Leuvens discoverydocument, maar staan hier
    // expliciet zodat Better Auth niet vóór elke redirect én callback opnieuw
    // het discoverydocument moet ophalen. Een tijdelijke storing van die
    // metadata-URL maakte anders zelfs het openen van de KU Leuven-login
    // onmogelijk.
    issuer: KUL_OIDC_ISSUER,
    authorizationUrl: KUL_OIDC_AUTHORIZATION_URL,
    tokenUrl: KUL_OIDC_TOKEN_URL,
    userInfoUrl: KUL_USERINFO_URL,
    ...(redirectURI ? { redirectURI } : {}),
    // KU Leuven's own OIDC test client requests `allattributes` in addition to
    // the standard scopes. It is not advertised in discovery, but it is the
    // scope that makes the client-specific ICTS attribute release available.
    scopes: ["openid", "profile", "email", "allattributes"],
    // The default generic-oauth implementation returns the ID-token claims
    // immediately when `sub` and `email` are present. Always fetch userinfo so
    // ICTS-released attributes (eduPersonOrgUnitDN, KULdipl, KULopl, ...) reach
    // mapProfileToUser.
    getUserInfo: getKulUserInfo,
    pkce: true,
    // ICTS registered the client with token_endpoint_auth_method
    // `client_secret_post`, so send the secret in the token request body. This
    // is also better-auth's default; we pin it so a future default change or a
    // provider re-registration cannot silently switch us to HTTP basic auth.
    authentication: "post" as const,
    // KU Leuven is authoritative for identity. Map to the fields better-auth
    // uses to locate/link an existing User. The email drives account linking
    // (see `accountLinking.trustedProviders` in auth.ts): it is the KU Leuven
    // address, or the address of the account that already carries this
    // r-number (see `resolveKulLink`). `rNumber` is stored so the onboarding form is
    // pre-filled; it only persists on first login (user creation), which is when
    // onboarding runs, so no override of later edits is needed. `rNumberFromKul`
    // marks it as authoritative so the form renders it read-only (like the
    // e-mail); a member who typed their own r-number keeps it editable. Both
    // require an additionalField in auth.ts (better-auth drops profile fields
    // that aren't declared there).
    mapProfileToUser: async (profile: ProfileLike) => {
      const email = profileEmail(profile);
      const rNumber = profileRNumber(profile);
      const hasUserInfo = wasKulUserInfoFetched(profile);
      const firwStudent = hasUserInfo ? firwStudentFromProfile(profile) : undefined;
      const firwStudentChangedAt = firwStudent === undefined ? undefined : new Date();
      // Een r-/s-nummer met `@student.kuleuven.be` is al uit het ID-token zeker;
      // voor een FirW-student met een partneradres (bv. `@student.uhasselt.be`)
      // telt `firwStudent` uit userinfo mee. Faalde userinfo tijdelijk, dan
      // overschrijven we een bestaande `kulStudent`-status niet.
      const kulStudent = kulStudentFromProfile(profile, email, { firwStudent });
      const kulStudentKnown = kulStudent || hasUserInfo;
      const kulStudentChangedAt = kulStudentKnown ? new Date() : undefined;

      // Het account waarop deze login landt, en het adres waarmee better-auth
      // het moet zoeken. Dat laatste is het adres van het account dat dit
      // r-nummer al draagt wanneer dat een ander is dan het KU Leuven-adres; zie
      // `resolveKulLink`.
      const link = email
        ? await resolveKulLink(
            { accountId: profileAccountId(profile), email, rNumber },
            kulLinkLookups,
          )
        : undefined;

      // Een bestaand account krijgt zijn status bij elke geslaagde
      // userinfo-call, atomair en enkel bij een echte wijziging. Dat moet hier:
      // better-auth neemt bij een koppeling niets uit het profiel over, dus de
      // velden hieronder landen enkel op een nieuw account.
      //
      // Behalve wanneer dit geen studentenlogin is en het account er nog een
      // KU Leuven-login naast heeft: een doctoraatsstudent die met zijn
      // u-nummer inlogt, zegt daarmee niets over zijn inschrijving, en zou
      // anders bij elke personeelslogin zijn FirW-status verliezen.
      const syncStatus =
        link?.userId != null &&
        kulStatusFromThisLogin(
          kulStudent,
          !kulStudent &&
            (await hasOtherKulLogin(link.userId, profileAccountId(profile))),
        );
      if (syncStatus && link?.userId && firwStudent !== undefined && firwStudentChangedAt) {
        await syncFirwStudent(link.userId, firwStudent, firwStudentChangedAt);
      }
      if (syncStatus && link?.userId && kulStudentChangedAt) {
        await syncKulStudent(link.userId, kulStudent, kulStudentChangedAt);
      }

      return {
        email: link?.email ?? email,
        name: profileName(profile),
        emailVerified: true,
        // Normalize KU Leuven's `locale` claim ("nl") to our enum; the raw
        // claim would otherwise leak through better-auth's `...userInfo` spread
        // and break sign-up with `Expected Locale` (see profileLocale above).
        locale: profileLocale(profile),
        ...(rNumber ? { rNumber, rNumberFromKul: true } : {}),
        ...(firwStudent !== undefined && firwStudentChangedAt
          ? { firwStudent, firwStudentChangedAt }
          : {}),
        ...(kulStudentChangedAt ? { kulStudent, kulStudentChangedAt } : {}),
      };
    },
  };
}
