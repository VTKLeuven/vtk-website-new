import Link from "@/components/ui/Link";
import { prisma } from "@vtk/db";
import { Card } from "@vtk/ui";
import type { Locale } from "@vtk/i18n";
import { requireAnyPermission } from "@/lib/session";
import { brusselsYMD, ymdKey } from "@/lib/brussels";
import { Markdown } from "@/components/ui/Markdown";
import {
  blocksRoom,
  isMultiDaySpan,
  isOpenRental,
  rentalGridSlot,
  RENTAL_STATUS_META,
} from "@/lib/theokotVerhuur";
import {
  depositChoiceLabel,
  getRentalConfig,
  getRentalFeedToken,
  getRentalGuide,
  getRentalQuestions,
  getRentalTemplates,
  rentalSenderLabel,
  rentalWhen,
} from "@/lib/theokotVerhuur-server";
import { signatureForUser } from "@/lib/mailSignature-server";
import { rentalMailVars, rentalReplyTo } from "@/lib/theokotVerhuurMail";
import { siteBaseUrl } from "@/lib/calendar/feeds";
import {
  currentWorkingYear,
  formatWorkingYear,
  parseWorkingYear,
  workingYearStart,
  workingYearTabs,
} from "@/lib/workingYear";
import { RentalBoard } from "./RentalBoard";
import {
  RentalConfigCard,
  RentalContractsCard,
  RentalFeedCard,
  RentalGuideCard,
  RentalQuestionsCard,
} from "./RentalSettingsCards";
import { RentalTemplatesCard } from "./RentalTemplatesCard";
import type { ContractDocView, RentalView } from "./types";


/**
 * Beheer van de Theokot-verhuur: de aanvragen die nog werk vragen, dezelfde
 * aanvragen als kalender, en de vaste gegevens eromheen (vragen, sjablonen,
 * huurcontracten, richtlijnen).
 *
 * Dit vervangt een Google Form met een Sheet ernaast. De volgorde van de tabs
 * volgt de weg die een aanvraag aflegt; zie docs/design-decisions.md
 * ("Theokot-verhuur").
 */

/** De tabbladen; elk is een eigen route onder /admin/theokot/verhuur (zie de layout). */
export type RentalTab = "aanvragen" | "verwerkt" | "kalender" | "instellingen" | "mails" | "documenten";

export async function RentalAdminPage({
  locale,
  jaar,
  tab,
  path,
}: {
  locale: Locale;
  jaar: string | undefined;
  tab: RentalTab;
  /** Het pad van dit tabblad, voor de werkingsjaren. */
  path: string;
}) {
  const nl = locale === "nl";

  const session = await requireAnyPermission(["theokot.rentals.view", "theokot.rentals.manage"]);
  const canManage =
    session.user.isSuperAdmin || session.permissions.includes("theokot.rentals.manage");

  const year = parseWorkingYear(jaar);

  // Het venster van één werkingsjaar (15 juli tot 15 juli). Alle aanvragen van
  // dat jaar gaan in één keer naar de client: het zijn er hooguit een paar
  // honderd, en dan bladert de kalender tussen maanden zonder iets op te halen.
  const from = workingYearStart(year);
  const to = workingYearStart(year + 1);

  const [rows, contractRows, config, templates, questions, guide, yearRows, feedToken] = await Promise.all([
    prisma.theokotRental.findMany({
      where: { startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: "asc" },
      include: {
        decidedBy: { select: { name: true } },
        messages: {
          orderBy: { sentAt: "desc" },
          select: {
            id: true,
            kind: true,
            to: true,
            subject: true,
            body: true,
            attachmentName: true,
            sentAt: true,
            sentViaMail: true,
            sentBy: { select: { name: true } },
          },
        },
      },
    }),
    prisma.theokotRentalContractDoc.findMany({
      orderBy: [{ audience: "asc" }, { locale: "asc" }],
      include: { uploadedBy: { select: { name: true } } },
    }),
    getRentalConfig(),
    getRentalTemplates(),
    getRentalQuestions(),
    getRentalGuide(),
    prisma.theokotRental.findMany({
      distinct: ["startsAt"],
      select: { startsAt: true },
      orderBy: { startsAt: "asc" },
    }),
    getRentalFeedToken(),
  ]);

  // De ondertekening onder elke mail is die van wie ze verstuurt, dus van wie nu
  // naar dit scherm kijkt. De voorbeelden tonen daarmee wat deze persoon straks
  // effectief onder zijn mail krijgt.
  const signature = await signatureForUser(session.user.id, nl ? "nl" : "en");

  const feedBaseUrl = `${siteBaseUrl()}/api/theokot/verhuur/feed/${feedToken}.ics`;

  const dateFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const shortFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const momentFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const timeFmt = new Intl.DateTimeFormat("nl-BE", {
    timeZone: "Europe/Brussels",
    hour: "2-digit",
    minute: "2-digit",
  });

  const extraById = new Map(questions.extra.map((question) => [question.id, question]));

  /** "20:00–02:00", of met de dagen erbij wanneer een verhuur langer dan een etmaal loopt. */
  const spanText = (startsAt: Date, endsAt: Date, separator: string) => {
    const slot = rentalGridSlot(startsAt, endsAt);
    return isMultiDaySpan(slot.minutes, slot.endMinutes)
      ? `${shortFmt.format(startsAt)} ${timeFmt.format(startsAt)}${separator}${shortFmt.format(slot.effectiveEndsAt)} ${timeFmt.format(slot.effectiveEndsAt)}`
      : `${timeFmt.format(startsAt)}${separator}${timeFmt.format(endsAt)}`;
  };

  const rentals: RentalView[] = rows.map((row) => {
    // Dezelfde rekensom als de publieke kalender, zodat een verhuur in het
    // beheer op dezelfde dagen staat als publiek.
    const slot = rentalGridSlot(row.startsAt, row.endsAt);
    const startDay = slot.day;
    const { minutes, endMinutes, effectiveEndsAt } = slot;
    const multiDay = isMultiDaySpan(minutes, endMinutes);

    const mailLocale = row.locale === "en" ? "en" : "nl";
    const answers = (row.extraAnswers ?? {}) as Record<string, string>;

    const clashes = rows
      .filter((other) => {
        if (other.id === row.id || !blocksRoom(other.status)) return false;
        const otherEffectiveEndsAt =
          other.endsAt.getTime() <= other.startsAt.getTime()
            ? new Date(other.endsAt.getTime() + 86_400_000)
            : other.endsAt;
        return other.startsAt < effectiveEndsAt && row.startsAt < otherEffectiveEndsAt;
      })
      .map((other) => ({
        id: other.id,
        label: `${other.responsibleName} (${RENTAL_STATUS_META[other.status][nl ? "nl" : "en"]}, ${spanText(other.startsAt, other.endsAt, "–")})`,
      }));

    const mailWhen = rentalWhen(row.startsAt, row.endsAt, mailLocale);

    return {
      id: row.id,
      day: startDay,
      minutes,
      endMinutes,
      multiDay,
      dateInput: startDay,
      endDateInput: multiDay ? ymdKey(brusselsYMD(effectiveEndsAt)) : "",
      startInput: timeFmt.format(row.startsAt),
      endInput: timeFmt.format(row.endsAt),
      dateLabel: multiDay
        ? `${dateFmt.format(row.startsAt)}, ${timeFmt.format(row.startsAt)} ${nl ? "tot" : "to"} ${dateFmt.format(effectiveEndsAt)}, ${timeFmt.format(effectiveEndsAt)}`
        : dateFmt.format(row.startsAt),
      dayLabel: multiDay
        ? `${shortFmt.format(row.startsAt)} – ${shortFmt.format(effectiveEndsAt)}`
        : shortFmt.format(row.startsAt),
      timeLabel: spanText(row.startsAt, row.endsAt, " – "),
      status: row.status,
      deposit: row.deposit,
      contract: row.contract,
      keyStatus: row.keyStatus,
      renterType: row.renterType,
      depositChoice: row.depositChoice,
      responsibleName: row.responsibleName,
      email: row.email,
      phone: row.phone,
      purpose: row.purpose,
      attendees: row.attendees,
      remarks: row.remarks,
      purposePublic: row.purposePublic,
      extraAnswers: Object.entries(answers)
        .filter(([, value]) => Boolean(value))
        .map(([id, value]) => ({
          id,
          // Een vraag die intussen weggehaald is, houdt haar antwoord: dan toont
          // het paneel de sleutel in plaats van niets.
          label: extraById.get(id)?.[nl ? "labelNl" : "labelEn"] || extraById.get(id)?.labelNl || id,
          value,
        })),
      internalNote: row.internalNote,
      decisionNote: row.decisionNote,
      locale: mailLocale,
      decidedAtLabel: row.decidedAt ? momentFmt.format(row.decidedAt) : null,
      decidedByName: row.decidedBy?.name ?? null,
      decidedViaMail: row.decidedViaMail,
      requesterNotifiedAtLabel: row.requesterNotifiedAt
        ? momentFmt.format(row.requesterNotifiedAt)
        : null,
      createdAtLabel: momentFmt.format(row.createdAt),
      clashes,
      messages: row.messages.map((message) => ({
        id: message.id,
        kind: message.kind,
        to: message.to,
        subject: message.subject,
        body: message.body,
        attachmentName: message.attachmentName,
        sentAtLabel: momentFmt.format(message.sentAt),
        sentByName: message.sentBy?.name ?? null,
        sentViaMail: message.sentViaMail,
      })),
      // De ondertekening komt er in het paneel bij; die staat los in de
      // instellingen en mag daar veranderen zonder dat elke rij herberekend wordt.
      mailVars: rentalMailVars(
        {
          responsibleName: row.responsibleName,
          mailDate: mailWhen.date,
          startTime: mailWhen.startTime,
          endTime: mailWhen.endTime,
          purpose: row.purpose,
          attendees: row.attendees,
          depositChoice: row.depositChoice,
          depositLabel: depositChoiceLabel(row.depositChoice, mailLocale),
          remarks: row.remarks,
          decisionNote: row.decisionNote,
        },
        "",
      ) as Record<string, string>,
    };
  });

  const contracts: ContractDocView[] = contractRows.map((row) => ({
    id: row.id,
    audience: row.audience,
    locale: row.locale,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    uploadedAtLabel: momentFmt.format(row.uploadedAt),
    uploadedByName: row.uploadedBy?.name ?? null,
    href: `/api/media/${row.storageKey}`,
  }));

  const contractAvailable: Record<string, boolean> = {};
  for (const row of contractRows) contractAvailable[`${row.audience}:${row.locale}`] = true;

  const open = rentals.filter((rental) => isOpenRental(rental.status));
  const processed = rentals.filter((rental) => !isOpenRental(rental.status));
  const unanswered = rentals.filter((rental) => rental.status === "UNANSWERED").length;

  const years = workingYearTabs(
    yearRows.map((row) => {
      const { year: y, month } = brusselsYMD(row.startsAt);
      // Het werkingsjaar begint op 15 juli; alles vóór juli hoort bij het vorige.
      return month >= 8 ? y : y - 1;
    }),
  );


  return (
    <div className="space-y-5">
      {/* De werkingsjaren gaan over de aanvragen, niet over de instellingen. */}
      {years.length > 1 && (tab === "aanvragen" || tab === "verwerkt" || tab === "kalender") && (
        <nav className="flex flex-wrap gap-2" aria-label={nl ? "Werkingsjaar" : "Working year"}>
          {years.map((value) => (
            <Link
              key={value}
              href={value === currentWorkingYear() ? path : `${path}?jaar=${value}`}
              aria-current={value === year ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                value === year
                  ? "border-vtk-ink bg-vtk-blue-soft text-vtk-ink"
                  : "border-vtk-blue/15 text-[#5c667f] hover:bg-vtk-blue-soft/60"
              }`}
            >
              {formatWorkingYear(value)}
            </Link>
          ))}
        </nav>
      )}

      {tab === "instellingen" ? (
        <>
          <RentalConfigCard nl={nl} config={config} />
          <RentalFeedCard nl={nl} feedBaseUrl={feedBaseUrl} />
          <RentalQuestionsCard nl={nl} questions={questions} />
        </>
      ) : tab === "mails" ? (
        <RentalTemplatesCard
          nl={nl}
          templates={templates}
          senderLabel={rentalSenderLabel()}
          signature={signature}
          replyTo={rentalReplyTo(config)}
        />
      ) : tab === "documenten" ? (
        <>
          <RentalContractsCard nl={nl} contracts={contracts} />
          <RentalGuideCard nl={nl} guide={guide} />
        </>
      ) : (
        <>
          {tab === "aanvragen" && guide.handbook.trim() && (
            <Card className="p-5">
              <details>
                <summary className="cursor-pointer list-none text-sm font-semibold text-vtk-ink">
                  {nl ? "Handleiding: hoe je een aanvraag behandelt" : "Handbook: how to handle a request"}
                  {unanswered > 0 && (
                    <span className="ml-2 text-xs font-normal text-[#5c667f]">
                      {nl
                        ? `${unanswered} ${unanswered === 1 ? "aanvraag wacht" : "aanvragen wachten"} op een antwoord`
                        : `${unanswered} ${unanswered === 1 ? "request is" : "requests are"} waiting for an answer`}
                    </span>
                  )}
                </summary>
                <div className="prose-vtk mt-3 border-t border-vtk-blue/10 pt-3">
                  <Markdown locale={locale}>{guide.handbook}</Markdown>
                </div>
              </details>
            </Card>
          )}

          <RentalBoard
            nl={nl}
            mode={tab === "kalender" ? "calendar" : tab === "verwerkt" ? "processed" : "queue"}
            rentals={tab === "kalender" ? rentals : tab === "verwerkt" ? processed : open}
            templates={templates}
            senderLabel={rentalSenderLabel()}
            signature={signature}
            contractAvailable={contractAvailable}
            canManage={canManage}
            feedBaseUrl={feedBaseUrl}
            emptyMessage={
              tab === "verwerkt"
                ? nl
                  ? "Nog niets verwerkt dit werkingsjaar."
                  : "Nothing processed this working year yet."
                : nl
                  ? "Geen openstaande aanvragen. Alles is beantwoord en afgerond."
                  : "No open requests. Everything is answered and wrapped up."
            }
          />
        </>
      )}
    </div>
  );
}
