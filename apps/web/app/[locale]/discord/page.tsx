import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card } from "@vtk/ui";
import { prisma } from "@vtk/db";
import { saveDiscordRolesAction } from "@/app/actions/discord-link";
import { SaveForm } from "@/components/ui/SaveForm";
import { channelsByCategory, courseChannels, isFull, MAX_EXTRA_CHANNELS } from "@/lib/discord/courseChannels";
import { linkRefusal } from "@/lib/discord/link";
import { discordLoginConfigured } from "@/lib/discord/oauth";
import { DISCORD_ROLE_CODES, DISCORD_ROLES, isDiscordRoleCode, type DiscordRoleCode, type DiscordRoleGroup } from "@/lib/discord/roleCatalog";
import { hasLocale } from "@/lib/locale";
import { requireSession } from "@/lib/session";
import { FreshKulLogin } from "./FreshKulLogin";

export const metadata: Metadata = { title: "Discord", robots: { index: false, follow: false } };

const ERRORS: Record<string, [nl: string, en: string]> = {
  BANNED: ["Je bent geband van de studentendiscord. Mail discord@vtk.be als dat niet klopt.", "You are banned from the student Discord. Mail discord@vtk.be if that is wrong."],
  INACTIVE: ["Je VTK-account is niet actief.", "Your VTK account is not active."],
  NOT_STUDENT: ["Dit is geen studentenaccount van KU Leuven. Alumni en personeel koppelen met de link hieronder, nadat een moderator hun Discord-account toeliet.", "This is not a KU Leuven student account. Alumni and staff link below, once a moderator has let their Discord account in."],
  DISCORD_TAKEN: ["Dit Discord-account hangt al aan een ander VTK-account.", "This Discord account is already linked to another VTK account."],
  // Enkel na de terugkeer van Discord; vooraf toont de pagina gewoon de KU Leuven-knop.
  LOGIN_TOO_OLD: ["Koppelen is niet gelukt. Ben je student, meld je dan opnieuw aan met KU Leuven. Ben je alumnus of werk je hier, vraag dan een moderator om je Discord-account toe te laten.", "Linking did not work. If you are a student, log in with KU Leuven again. If you are an alumnus or staff, ask a moderator to let your Discord account in."],
  CANCELLED: ["Je brak het aanmelden bij Discord af.", "You cancelled the Discord login."],
  DISCORD_FAILED: ["Discord antwoordde niet zoals verwacht. Probeer het opnieuw.", "Discord did not answer as expected. Please try again."],
  STATE: ["De aanmelding is verlopen. Probeer het opnieuw.", "The login expired. Please try again."],
  NOT_CONFIGURED: ["Koppelen met Discord staat nog niet aan.", "Linking with Discord is not switched on yet."],
};

const GROUPS: [group: DiscordRoleGroup, nl: string, en: string][] = [
  ["year", "Jaar", "Year"],
  ["programme", "Richting", "Programme"],
  ["package", "Keuzepakket (3de bachelor)", "Elective package (3rd bachelor)"],
  ["colour", "Kleur van je naam", "Colour of your name"],
];

function roleLabel(code: DiscordRoleCode): string {
  const role: { name: string; detail?: string } = DISCORD_ROLES[code];
  return role.detail ? `${role.name}: ${role.detail}` : role.name;
}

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
    select: { discordId: true, discordUsername: true, discordVerifiedAt: true, discordChosenRoles: true, discordChosenChannels: true },
  });
  const linked = Boolean(user.discordId && user.discordVerifiedAt);
  const categories = linked ? channelsByCategory(await courseChannels()) : [];
  const hasColour = user.discordChosenRoles.some((code) => isDiscordRoleCode(code) && DISCORD_ROLES[code].group === "colour");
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
                  ? `Gekoppeld als ${user.discordUsername ?? "Discord-gebruiker"}. Met je rollen kies je welke kanalen je ziet. Je kan ze hier altijd veranderen, ook via de knop in #account-en-rollen op Discord.`
                  : `Linked as ${user.discordUsername ?? "Discord user"}. Your roles decide which channels you see. You can always change them here, or with the button in #account-en-rollen on Discord.`}
              </p>
              <SaveForm
                action={saveDiscordRolesAction}
                className="space-y-5"
                submitLabel={nl ? "Rollen opslaan" : "Save roles"}
                savingLabel={nl ? "Bezig..." : "Saving..."}
                savedMessage={nl ? "Rollen opgeslagen." : "Roles saved."}
                errorMessages={{
                  COURSE_FULL: nl ? 'Een van de vakken die je bijkoos is vol. Herlaad de pagina, of neem "Alle vakken".' : 'One of the courses you added is full. Reload the page, or take "Alle vakken".',
                  TOO_MANY_CHANNELS: nl ? `Kies hoogstens ${MAX_EXTRA_CHANNELS} losse vakken, of neem "Alle vakken".` : `Pick at most ${MAX_EXTRA_CHANNELS} extra courses, or take "Alle vakken".`,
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
                          <input
                            type={group === "colour" ? "radio" : "checkbox"}
                            name={group === "colour" ? "colour" : "role"}
                            value={code}
                            defaultChecked={user.discordChosenRoles.includes(code)}
                          />
                          {roleLabel(code)}
                        </label>
                      ))}
                      {group === "colour" ? (
                        <label className="flex items-center gap-2 text-sm">
                          <input type="radio" name="colour" value="" defaultChecked={!hasColour} />
                          {nl ? "Geen" : "None"}
                        </label>
                      ) : null}
                    </div>
                  </fieldset>
                ))}
                {categories.length > 0 ? (
                  <fieldset>
                    <legend className="mb-2 text-sm font-semibold">{nl ? "Losse vakken" : "Extra courses"}</legend>
                    <p className="mb-2 text-sm text-vtk-body">
                      {nl
                        ? `Vakken van een andere richting of een ander jaar. Je kan er ${MAX_EXTRA_CHANNELS} kiezen, of "Alle vakken" hierboven.`
                        : `Courses from another programme or year. You can pick ${MAX_EXTRA_CHANNELS}, or "Alle vakken" above.`}
                    </p>
                    <div className="divide-y divide-vtk-blue/10">
                      {categories.map(([category, channels]) => {
                        const count = channels.filter((channel) => user.discordChosenChannels.includes(channel.id)).length;
                        return (
                          <details key={category} className="py-2" open={count > 0}>
                            <summary className="cursor-pointer text-sm">{count > 0 ? `${category} (${count})` : category}</summary>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              {channels.map((channel) => {
                                const chosen = user.discordChosenChannels.includes(channel.id);
                                const full = isFull(channel) && !chosen;
                                return (
                                  <label key={channel.id} className={`flex min-w-0 items-center gap-2 text-sm ${full ? "opacity-60" : ""}`}>
                                    <input type="checkbox" name="channel" value={channel.id} defaultChecked={chosen} disabled={full} />
                                    <span className="min-w-0 break-words">
                                      {channel.name.replaceAll("-", " ")}
                                      {full ? (nl ? " (vol)" : " (full)") : ""}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  </fieldset>
                ) : null}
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
                  ? "Hiermee koppel je je VTK-account aan je Discord-account."
                  : "This links your VTK account to your Discord account."}
              </p>
              {/* Een route handler die doorstuurt naar Discord: geen <Link>, die zou prefetchen. */}
              <a className="vtk-button vtk-button-primary" href={`/api/discord/start?locale=${locale}`}>
                {nl ? "Aanmelden met Discord" : "Log in with Discord"}
              </a>
            </>
          ) : refusal === null && !error ? (
            <p className="text-sm text-vtk-body">{ERRORS.NOT_CONFIGURED[nl ? 0 : 1]}</p>
          ) : null}
          {(refusal === "LOGIN_TOO_OLD" || refusal === "NOT_STUDENT") && discordLoginConfigured() ? (
            <p className="text-sm text-vtk-body">
              {nl ? "Alumnus, of toegelaten door een moderator? " : "Alumnus, or let in by a moderator? "}
              <a className="underline" href={`/api/discord/start?locale=${locale}`}>
                {nl ? "Aanmelden met Discord" : "Log in with Discord"}
              </a>
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
