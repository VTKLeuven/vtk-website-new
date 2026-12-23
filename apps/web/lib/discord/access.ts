/**
 * Wie de studentendiscord mag zien. Puur, zodat de regels zonder database en
 * zonder Discord te testen zijn. Zie docs/discord-toegang.md.
 */

export type AccessAccount = {
  active: boolean;
  deletedAt: Date | null;
  /** De laatste KU Leuven-login was een studentenaccount. */
  kulStudent: boolean;
  /** Goedgekeurd door het beheer zonder studentenlogin. */
  approved: boolean;
};

export type AccessBan = { endsAt: Date | null; liftedAt: Date | null };

export type AccessRefusal = "BANNED" | "INACTIVE" | "LOGIN_TOO_OLD" | "NOT_STUDENT";

/** Zo vers moet de KU Leuven-login zijn waarmee iemand koppelt. */
export const FRESH_LOGIN_MS = 15 * 60 * 1000;

export function banIsActive(ban: AccessBan, now: Date): boolean {
  return ban.liftedAt === null && (ban.endsAt === null || ban.endsAt > now);
}

/**
 * Mag dit account nu koppelen? `null` is ja. Een ban gaat voor op alles, ook op
 * een goedkeuring. `kulStudent` valt niet vanzelf weg na het afstuderen, daarom
 * telt die enkel samen met een verse KU Leuven-login.
 */
export function accessRefusal(input: {
  account: AccessAccount;
  bans: readonly AccessBan[];
  kulLoginAt: Date | null;
  now: Date;
  /** Enkel op een testomgeving, zie `guestsAllowed`. */
  guests?: boolean;
}): AccessRefusal | null {
  const { account, bans, kulLoginAt, now, guests } = input;
  if (bans.some((ban) => banIsActive(ban, now))) return "BANNED";
  if (!account.active || account.deletedAt) return "INACTIVE";
  if (account.approved || guests) return null;
  const age = kulLoginAt ? now.getTime() - kulLoginAt.getTime() : Infinity;
  if (age < 0 || age > FRESH_LOGIN_MS) return "LOGIN_TOO_OLD";
  return account.kulStudent ? null : "NOT_STUDENT";
}

const TEST_HOSTS = ["dev.vtk.be", "localhost"];

/**
 * Mag elk VTK-account koppelen, ook zonder studentenlogin? Om met gasten te
 * testen. De host telt mee, zodat een vergeten `true` op vtk.be niets opent.
 */
export function guestsAllowed(env: { DISCORD_TEST_GUESTS?: string; BETTER_AUTH_URL?: string }): boolean {
  if (env.DISCORD_TEST_GUESTS !== "true" || !env.BETTER_AUTH_URL) return false;
  return URL.canParse(env.BETTER_AUTH_URL) && TEST_HOSTS.includes(new URL(env.BETTER_AUTH_URL).hostname);
}

/** `r0123456@kuleuven.be` of `r0123456`: de studentenlogin, geen personeelslogin. */
const STUDENT_LOGIN = /^[rs]\d{7}(?:@|$)/i;

/**
 * Wanneer dit account het laatst met een studentenlogin binnenkwam. Een
 * personeelslogin op hetzelfde account telt niet: die laat `kulStudent` staan,
 * en zou een vervallen studentenstatus anders vers doen lijken.
 */
export function studentLoginAt(accounts: readonly { accountId: string; updatedAt: Date }[]): Date | null {
  const times = accounts.filter((a) => STUDENT_LOGIN.test(a.accountId)).map((a) => a.updatedAt.getTime());
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}
