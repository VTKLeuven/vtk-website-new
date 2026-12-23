import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card } from "@vtk/ui";
import { prisma } from "@vtk/db";
import { saveDiscordRolesAction } from "@/app/actions/discord-link";
import { SaveForm } from "@/components/ui/SaveForm";
import { linkRefusal } from "@/lib/discord/link";
import { discordLoginConfigured } from "@/lib/discord/oauth";
import { DISCORD_ROLE_CODES, DISCORD_ROLES, type DiscordRoleGroup } from "@/lib/discord/roleCatalog";
import { hasLocale } from "@/lib/locale";
import { requireSession } from "@/lib/session";
import { FreshKulLogin } from "./FreshKulLogin";

export const metadata: Metadata = { title: "Discord", robots: { index: false, follow: false } };

const ERRORS: Record<string, [nl: string, en: string]> = {
  BANNED: ["Je bent geband van de studentendiscord. Mail it@vtk.be als dat niet klopt.", "You are banned from the student Discord. Mail it@vtk.be if that is wrong."],
  INACTIVE: ["Je VTK-account is niet actief.", "Your VTK account is not active."],
  NOT_STUDENT: ["Dit is geen studentenaccount van KU Leuven. Was je student of werk je hier? Mail it@vtk.be.", "This is not a KU Leuven student account. Former student or staff? Mail it@vtk.be."],
  DISCORD_TAKEN: ["Dit Discord-account hangt al aan een ander VTK-account.", "This Discord account is already linked to another VTK account."],
  CANCELLED: ["Je brak het aanmelden bij Discord af.", "You cancelled the Discord login."],
  DISCORD_FAILED: ["Discord antwoordde niet zoals verwacht. Probeer het opnieuw.", "Discord did not answer as expected. Please try again."],
  STATE: ["De aanmelding is verlopen. Probeer het opnieuw.", "The login expired. Please try again."],
  NOT_CONFIGURED: ["Koppelen met Discord staat nog niet aan.", "Linking with Discord is not switched on yet."],
};

const GROUPS: [group: DiscordRoleGroup, nl: string, en: string][] = [
  ["year", "Jaar", "Year"],
  ["programme", "Richting", "Programme"],
  ["colour", "Kleur van je naam (één)", "Colour of your name (one)"],
];

/** Koppelen met de studentendiscord, en daarna je rollen kiezen. Zie docs/discord-toegang.md. */
export default async function DiscordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ fout?: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const path = nl ? "/discord" : "/en/discord";
  const { fout } = await searchParams;
  const session = await requireSession(`${nl ? "" : "/en"}/inloggen?next=${encodeURIComponent(path)}`);
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: session.user.id },
    select: { discordId: true, discordUsername: true, discordVerifiedAt: true, discordChosenRoles: true },
  });
  const linked = Boolean(user.discordId && user.discordVerifiedAt);
  const refusal = linked ? null : await linkRefusal(session.user.id, null, new Date());
  const errorCode = refusal && refusal !== "LOGIN_TOO_OLD" ? refusal : fout;
  const error = errorCode && Object.hasOwn(ERRORS, errorCode) ? ERRORS[errorCode][nl ? 0 : 1] : null;

  return (
    <div className="vtk-page">
      <header className="vtk-page-head">
        <div>
          <h1 className="vtk-page-title">Discord</h1>
        </div>
      </header>
      <div className="vtk-page-shell">
        <Card className="max-w-2xl space-y-4 p-6">
          {error && !linked ? <p role="alert" className="text-sm text-vtk-danger">{error}</p> : null}
          {linked ? (
            <>
              <p className="text-sm text-vtk-body">
                {nl
                  ? `Gekoppeld als ${user.discordUsername ?? "Discord-gebruiker"}. Je rollen bepalen welke kanalen je ziet; een wijziging staat meestal binnen een minuut op Discord.`
                  : `Linked as ${user.discordUsername ?? "Discord user"}. Your roles decide which channels you see; a change usually reaches Discord within a minute.`}
              </p>
              <SaveForm
                action={saveDiscordRolesAction}
                className="space-y-5"
                submitLabel={nl ? "Rollen opslaan" : "Save roles"}
                savingLabel={nl ? "Bezig..." : "Saving..."}
                savedMessage={nl ? "Rollen opgeslagen." : "Roles saved."}
                errorMessages={{
                  DISCORD_NOT_LINKED: nl ? "Koppel eerst je Discord-account." : "Link your Discord account first.",
                }}
                fallbackErrorMessage={nl ? "Opslaan mislukt." : "Saving failed."}
                resetOnSuccess={false}
              >
                {GROUPS.map(([group, labelNl, labelEn]) => (
                  <fieldset key={group}>
                    <legend className="mb-2 text-sm font-semibold">{nl ? labelNl : labelEn}</legend>
                    <div className="flex flex-wrap gap-x-5 gap-y-2">
                      {DISCORD_ROLE_CODES.filter((code) => DISCORD_ROLES[code].group === group).map((code) => (
                        <label key={code} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="role" value={code} defaultChecked={user.discordChosenRoles.includes(code)} />
                          {DISCORD_ROLES[code].name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </SaveForm>
            </>
          ) : refusal === "LOGIN_TOO_OLD" ? (
            <>
              <p className="text-sm text-vtk-body">
                {nl
                  ? "De Discord is voor studenten. Meld je opnieuw aan met KU Leuven, dan weten we dat je er nu een bent."
                  : "The Discord is for students. Log in with KU Leuven again so we know you are one right now."}
              </p>
              <FreshKulLogin next={path} label={nl ? "Aanmelden met KU Leuven" : "Log in with KU Leuven"} busyLabel={nl ? "Bezig..." : "Working..."} />
            </>
          ) : refusal === null && discordLoginConfigured() ? (
            <>
              <p className="text-sm text-vtk-body">
                {nl
                  ? "Meld je aan bij Discord met het account dat je op de server gebruikt. We bewaren je Discord-naam en -id bij je VTK-account; een ban geldt voor je VTK-account."
                  : "Log in to Discord with the account you use on the server. We keep your Discord name and id with your VTK account; a ban applies to your VTK account."}
              </p>
              {/* Een route handler die doorstuurt naar Discord: geen <Link>, die zou prefetchen. */}
              <a className="vtk-button vtk-button-primary" href={`/api/discord/start?locale=${locale}`}>
                {nl ? "Aanmelden met Discord" : "Log in with Discord"}
              </a>
            </>
          ) : refusal === null && !error ? (
            <p className="text-sm text-vtk-body">{ERRORS.NOT_CONFIGURED[nl ? 0 : 1]}</p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
