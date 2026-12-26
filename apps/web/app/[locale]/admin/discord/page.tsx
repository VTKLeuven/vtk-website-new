import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { Button, Card, Input, Label } from "@vtk/ui";
import {
  approveForDiscordAction,
  banFromDiscordAction,
  liftDiscordBanAction,
  unlinkDiscordByAdminAction,
} from "@/app/actions/discord-admin";
import { ConfirmIconButton } from "@/components/ui/DeleteIconButton";
import { IconLink } from "@/components/ui/IconButton";
import { LinkOffIcon, UndoIcon, UserIcon } from "@/components/ui/icons";
import { SaveForm } from "@/components/ui/SaveForm";
import { banIsActive } from "@/lib/discord/access";
import { CHANNEL_CAPACITY, courseChannels, crowdedChannels, isFull } from "@/lib/discord/courseChannels";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";

const PAGE = 100;

/** Wie op de studentendiscord bij welk VTK-account hoort, en de banlijst. */
export default async function AdminDiscordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const session = await requirePermission("discord.manage");
  const canEditUsers = session.user.isSuperAdmin || session.permissions.includes("users.edit");
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const now = new Date();
  const contains = { contains: q, mode: "insensitive" as const };

  const linkedWhere: Prisma.UserWhereInput = {
    deletedAt: null,
    AND: [
      { OR: [{ discordId: { not: null } }, { discordApprovedById: { not: null } }] },
      ...(q ? [{ OR: [{ name: contains }, { rNumber: contains }, { email: contains }, { discordUsername: contains }, { discordId: q }] }] : []),
    ],
  };
  const crowded = crowdedChannels(await courseChannels());
  const [linked, linkedCount, bans, stuck] = await Promise.all([
    prisma.user.findMany({
      where: linkedWhere,
      orderBy: { name: "asc" },
      take: PAGE,
      select: { id: true, name: true, rNumber: true, discordId: true, discordUsername: true, discordVerifiedAt: true, discordApprovedById: true },
    }),
    prisma.user.count({ where: linkedWhere }),
    prisma.discordBan.findMany({
      where: q ? { OR: [{ discordUsername: contains }, { discordId: q }, { reason: contains }] } : {},
      orderBy: { createdAt: "desc" },
      take: PAGE,
    }),
    prisma.discordBotTask.findMany({
      where: { doneAt: null, error: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, kind: true, discordId: true, error: true },
    }),
  ]);
  const personIds = [...new Set(bans.flatMap((ban) => [ban.userId, ban.createdById]).filter((id): id is string => id !== null))];
  const people = new Map(
    (await prisma.user.findMany({ where: { id: { in: personIds } }, select: { id: true, name: true, rNumber: true } })).map((u) => [u.id, u]),
  );
  const date = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", { timeZone: "Europe/Brussels", dateStyle: "medium" });
  const profile = (id: string, name: string) =>
    canEditUsers ? (
      <IconLink href={`${base}/admin/gebruikers/${id}`} label={nl ? "Profiel openen" : "Open profile"} srLabel={`${nl ? "Profiel openen" : "Open profile"}: ${name}`}>
        <UserIcon />
      </IconLink>
    ) : null;
  const saving = nl ? "Bezig..." : "Saving...";
  const cancel = nl ? "Annuleren" : "Cancel";
  const failed = nl ? "Dat is niet gelukt." : "That did not work.";
  const muted = "text-sm text-[#5c667f]";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Discord</h1>

      {stuck.length > 0 ? (
        <Card className="space-y-2 p-5">
          <h2 className="text-lg font-semibold">{nl ? "De bot kreeg dit niet gedaan" : "The bot could not do this"}</h2>
          <ul className="space-y-1 text-sm text-vtk-danger">
            {stuck.map((task) => (
              <li key={task.id}>{`${task.kind} ${task.discordId}: ${task.error}`}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      {crowded.length > 0 ? (
        <Card className="space-y-2 p-5">
          <h2 className="text-lg font-semibold">{nl ? "Vakkanalen die vol raken" : "Course channels filling up"}</h2>
          <p className="text-sm">
            {nl
              ? `Discord laat ${CHANNEL_CAPACITY} rollen en leden toe per kanaal. Geef deze vakken een eigen rol voor ze vol zijn.`
              : `Discord allows ${CHANNEL_CAPACITY} roles and members per channel. Give these courses their own role before they are full.`}
          </p>
          <ul className="space-y-1 text-sm">
            {crowded.map((channel) => (
              <li key={channel.id} className={isFull(channel) ? "text-vtk-danger" : undefined}>
                {`#${channel.name}: ${channel.used} / ${CHANNEL_CAPACITY}${isFull(channel) ? (nl ? " (vol, niet meer te kiezen)" : " (full, cannot be picked)") : ""}`}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <form className="flex flex-wrap items-end gap-3" role="search">
        <div className="min-w-[240px] flex-1">
          <Label htmlFor="q">{nl ? "Zoeken" : "Search"}</Label>
          <Input id="q" name="q" defaultValue={q} placeholder={nl ? "Naam, r-nummer of Discord-naam" : "Name, r-number or Discord name"} />
        </div>
        <Button type="submit">{nl ? "Zoeken" : "Search"}</Button>
      </form>

      <Card className="p-5">
        <h2 className="mb-3 text-lg font-semibold">{nl ? "Bannen" : "Ban"}</h2>
        <SaveForm
          action={banFromDiscordAction}
          className="flex flex-wrap items-end gap-3"
          submitLabel={nl ? "Bannen" : "Ban"}
          savingLabel={saving}
          savedMessage={nl ? "Geband. De bot haalt het lid van de server." : "Banned. The bot removes the member from the server."}
          errorMessages={{
            WHO_MISSING: nl ? "Vul een r-nummer of Discord-id in." : "Fill in an r-number or Discord id.",
            REASON_MISSING: nl ? "Vul een reden in." : "Fill in a reason.",
            END_INVALID: nl ? "De einddatum moet in de toekomst liggen." : "The end date must be in the future.",
            USER_NOT_FOUND: nl ? "Geen lid met dit r-nummer." : "No member with this r-number.",
            ALREADY_BANNED: nl ? "Deze persoon is al geband." : "This person is already banned.",
          }}
          fallbackErrorMessage={failed}
        >
          <div>
            <Label htmlFor="who">{nl ? "R-nummer of Discord-id" : "R-number or Discord id"}</Label>
            <Input id="who" name="who" required />
          </div>
          <div className="min-w-[200px] flex-1">
            <Label htmlFor="reason">{nl ? "Reden" : "Reason"}</Label>
            <Input id="reason" name="reason" required maxLength={1000} />
          </div>
          <div>
            <Label htmlFor="endsAt">{nl ? "Tot en met (leeg = altijd)" : "Until (empty = forever)"}</Label>
            <Input id="endsAt" name="endsAt" type="date" />
          </div>
        </SaveForm>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-lg font-semibold">{nl ? "Banlijst" : "Ban list"}</h2>
        {bans.length === 0 ? <div className={muted}>{nl ? "Geen bans." : "No bans."}</div> : null}
        <ul className="divide-y divide-vtk-blue/10">
          {bans.map((ban) => {
            const person = ban.userId ? people.get(ban.userId) : undefined;
            const name = person?.name ?? ban.discordUsername ?? ban.discordId ?? (nl ? "Gewist account" : "Deleted account");
            const active = banIsActive(ban, now);
            const by = ban.createdById ? people.get(ban.createdById)?.name : ban.moderatorName;
            return (
              <li key={ban.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 text-sm">
                  <div className="font-semibold">
                    {name}
                    {person?.rNumber ? ` (${person.rNumber})` : ""}
                    {active ? "" : nl ? " · afgelopen" : " · ended"}
                  </div>
                  <div>{ban.reason}</div>
                  <div className={muted}>
                    {[
                      date.format(ban.createdAt),
                      by ? `${nl ? "door" : "by"} ${by}` : null,
                      person && ban.discordId ? `Discord: ${ban.discordUsername ?? ban.discordId}` : null,
                      ban.source === "DISCORD" ? (nl ? "via Discord" : "through Discord") : null,
                      ban.endsAt ? `${nl ? "tot en met" : "until"} ${date.format(ban.endsAt)}` : nl ? "geen einddatum" : "no end date",
                      ban.userId || ban.personKey ? null : nl ? "geen VTK-account gekoppeld" : "no VTK account linked",
                    ].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="flex gap-2">
                  {person ? profile(person.id, person.name) : null}
                  {active ? (
                    <ConfirmIconButton
                      action={liftDiscordBanAction}
                      fields={{ id: ban.id }}
                      icon={<UndoIcon />}
                      destructive={false}
                      label={nl ? "Ban opheffen" : "Lift ban"}
                      srLabel={`${nl ? "Ban opheffen" : "Lift ban"}: ${name}`}
                      title={nl ? "Ban opheffen?" : "Lift this ban?"}
                      description={nl ? `${name} kan daarna opnieuw koppelen op vtk.be/discord. De ban blijft in de lijst staan als afgelopen.` : `${name} can link again on vtk.be/discord afterwards. The ban stays in the list as ended.`}
                      confirmLabel={nl ? "Opheffen" : "Lift"}
                      cancelLabel={cancel}
                      successMessage={nl ? "Ban opgeheven." : "Ban lifted."}
                      errorFallback={failed}
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-lg font-semibold">{nl ? "Toelaten zonder studentenlogin" : "Allow without a student login"}</h2>
        <SaveForm
          action={approveForDiscordAction}
          className="flex flex-wrap items-end gap-3"
          submitLabel={nl ? "Toelaten" : "Allow"}
          savingLabel={saving}
          savedMessage={nl ? "Toegelaten. Koppelen doet het lid zelf op vtk.be/discord." : "Allowed. The member links on vtk.be/discord."}
          errorMessages={{
            WHO_MISSING: nl ? "Vul een e-mailadres in." : "Fill in an e-mail address.",
            USER_NOT_FOUND: nl ? "Geen actief VTK-account met dit adres." : "No active VTK account with this address.",
          }}
          fallbackErrorMessage={failed}
        >
          <div className="min-w-[260px]">
            <Label htmlFor="email">{nl ? "E-mailadres van het VTK-account" : "E-mail address of the VTK account"}</Label>
            <Input id="email" name="email" type="email" required />
          </div>
        </SaveForm>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-lg font-semibold">{`${nl ? "Gekoppelde accounts" : "Linked accounts"} (${linkedCount})`}</h2>
        {linkedCount > linked.length ? (
          <div className={muted}>{nl ? `De eerste ${PAGE}; zoek om de rest te vinden.` : `The first ${PAGE}; search to find the rest.`}</div>
        ) : null}
        <ul className="divide-y divide-vtk-blue/10">
          {linked.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                <div className="font-semibold">{user.name}{user.rNumber ? ` (${user.rNumber})` : ""}</div>
                <div className={muted}>
                  {[
                    user.discordId ? `${user.discordUsername ?? "?"} · ${user.discordId}` : nl ? "nog niet gekoppeld" : "not linked yet",
                    user.discordVerifiedAt
                      ? `${nl ? "geverifieerd" : "verified"} ${date.format(user.discordVerifiedAt)}`
                      : user.discordId ? (nl ? "niet geverifieerd" : "not verified") : null,
                    user.discordApprovedById ? (nl ? "toegelaten door het beheer" : "allowed by an admin") : null,
                  ].filter(Boolean).join(" · ")}
                </div>
              </div>
              <div className="flex gap-2">
                {profile(user.id, user.name)}
                <ConfirmIconButton
                  action={unlinkDiscordByAdminAction}
                  fields={{ id: user.id }}
                  icon={<LinkOffIcon />}
                  tone="danger"
                  label={nl ? "Loskoppelen" : "Unlink"}
                  srLabel={`${nl ? "Loskoppelen" : "Unlink"}: ${user.name}`}
                  title={nl ? "Discord loskoppelen?" : "Unlink Discord?"}
                  description={nl ? `${user.name} verliest de toegang tot de studentendiscord en een eventuele toelating, tot er opnieuw gekoppeld is. Het VTK-account en bans blijven.` : `${user.name} loses access to the student Discord and any approval until linking again. The VTK account and bans stay.`}
                  confirmLabel={nl ? "Loskoppelen" : "Unlink"}
                  cancelLabel={cancel}
                  successMessage={nl ? "Losgekoppeld." : "Unlinked."}
                  errorFallback={failed}
                />
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
