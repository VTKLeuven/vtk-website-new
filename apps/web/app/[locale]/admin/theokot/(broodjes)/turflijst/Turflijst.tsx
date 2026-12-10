import Link from "@/components/ui/Link";
import { prisma } from "@vtk/db";
import type { Locale } from "@vtk/i18n";
import { brusselsTimeOnDay } from "@/lib/theokot";
import { brusselsWallClock, brusselsYMD, shiftYMD, ymdKey } from "@/lib/brussels";
import {
  ACTIVE_THEOKOT_MEETING_WHERE,
  buildMeetingOnlyTurfRows,
  buildSessionTurfRows,
  buildTurfDrinks,
  countUniqueTurfDays,
  isTheokotMeetingSandwich,
  meetingKindsLabel,
  mergeTurfDays,
  selectTurfDay,
  turfDayOptionLabel,
  type TurfDrinkGroup,
  type TurfRow,
} from "@/lib/theokotTurflijst";
import { PrintButton } from "./PrintButton";
import { SaleDayPicker } from "./SaleDayPicker";

import "@/app/design/vtk-basic.css";

/**
 * De lijst bestelde broodjes van één verkoopdag (of van een dag zonder
 * verkoopdag waarop wel een grocomeet of VTK Bureau met Theokot-broodjes of
 * -drankjes valt), om te smeren en te turven.
 * Staat op twee adressen: in de admin (`/admin/theokot/turflijst`) en op de
 * balie-pc (`/theokot/balie/turflijst`). Elke pagina controleert zelf de toegang
 * en geeft haar eigen `path` mee, zodat de dagkiezer op dezelfde pagina blijft.
 */
export async function Turflijst({
  locale,
  date,
  alles,
  path,
}: {
  locale: Locale;
  date?: string;
  alles?: string;
  /** Het adres van deze pagina zonder taal. */
  path: string;
}) {
  const nl = locale === "nl";
  const base = nl ? "" : "/en";

  // Beschikbare dagen voor de kiezer. Standaard de laatste drie maanden plus
  // alles wat nog komt: een lijst van elke dag ooit wordt na een paar jaar
  // onbruikbaar. Wie verder terug moet, zet ze met één klik helemaal open.
  // Ook dagen zonder verkoopdag maar mét actieve vergaderingsbroodjes of
  // -drankjes (grocomeet / VTK Bureau) komen mee, zodat elke Theokotter ze
  // hier ziet en kan afdrukken.
  const showAll = alles === "1";
  const since = shiftYMD(brusselsYMD(new Date()), -92);
  const sinceDate = brusselsWallClock(since.year, since.month, since.day, "00:00");

  const [allSessions, allMeetings, olderSessions, olderMeetings] = await Promise.all([
    prisma.theokotSession.findMany({
      where: showAll ? undefined : { date: { gte: sinceDate } },
      orderBy: { date: "desc" },
      select: { id: true, date: true },
    }),
    prisma.meeting.findMany({
      where: showAll
        ? ACTIVE_THEOKOT_MEETING_WHERE
        : { AND: [{ startsAt: { gte: sinceDate } }, ACTIVE_THEOKOT_MEETING_WHERE] },
      orderBy: { startsAt: "desc" },
      select: { id: true, startsAt: true, kind: true },
    }),
    showAll
      ? Promise.resolve([])
      : prisma.theokotSession.findMany({
          where: { date: { lt: sinceDate } },
          select: { date: true },
        }),
    showAll
      ? Promise.resolve([])
      : prisma.meeting.findMany({
          where: { AND: [{ startsAt: { lt: sinceDate } }, ACTIVE_THEOKOT_MEETING_WHERE] },
          select: { startsAt: true },
        }),
  ]);

  const olderCount = showAll
    ? 0
    : countUniqueTurfDays(
        olderSessions.map((s) => s.date),
        olderMeetings.map((m) => m.startsAt),
      );

  const dayLabel = (d: Date) =>
    new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
      timeZone: "Europe/Brussels",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  const timeLabel = (d: Date) =>
    new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
      timeZone: "Europe/Brussels",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);

  // Zonder gekozen dag de eerstvolgende dag (verkoopdag of vergaderingsdag),
  // vandaag inbegrepen: dat is de lijst die iemand in de Theokot nodig heeft.
  const days = mergeTurfDays(allSessions, allMeetings);
  const today = ymdKey(brusselsYMD(new Date()));
  const selected = selectTurfDay(days, date, today);

  let items: TurfRow[] = [];
  let sessionDate: Date | null = null;
  let meetingDrinks: TurfDrinkGroup[] = [];
  let meetingSchedule: Array<{ label: string; time: string }> = [];

  if (selected) {
    // Niet "plus 24 uur": op de twee dagen dat de klok verspringt, schuift dat
    // venster een uur en valt een vergadering er net binnen of buiten.
    const dayStart = brusselsTimeOnDay(selected.date, "00:00");
    const next = shiftYMD(brusselsYMD(selected.date), 1);
    const dayEnd = brusselsWallClock(next.year, next.month, next.day, "00:00");

    if (selected.sessionId) {
      const full = await prisma.theokotSession.findUnique({
        where: { id: selected.sessionId },
        include: {
          items: { orderBy: { order: "asc" } },
        },
      });
      if (full) {
        sessionDate = full.date;

        // De broodjes van de grocomeet en het bureau gaan in een aparte doos, dus
        // ze krijgen hun eigen kolom in plaats van in het studentenaantal te
        // verdwijnen. Wat een groco zelf bij Theokot bestelde op een dag met een
        // grocomeet (`TheokotOrder.grocomeetId`), hoort ook in die doos.
        const [used, released, grocoOrdered, reservations] = await Promise.all([
          prisma.theokotOrderLine.groupBy({
            by: ["sessionItemId"],
            where: { sessionItem: { sessionId: full.id }, order: { grocomeetId: null } },
            _sum: { quantity: true },
          }),
          // Na de deadline vrijgegeven: al gemaakt, en wie het overneemt, haalt het
          // aan dezelfde balie. Een herdruk na een vrijgave toont dus hetzelfde.
          prisma.theokotOrderRelease.groupBy({
            by: ["sessionItemId"],
            where: { sessionItem: { sessionId: full.id } },
            _sum: { quantity: true },
          }),
          prisma.theokotOrderLine.groupBy({
            by: ["sessionItemId"],
            where: { sessionItem: { sessionId: full.id }, order: { grocomeetId: { not: null } } },
            _sum: { quantity: true },
          }),
          prisma.meetingReservation.findMany({
            where: {
              status: "ACTIVE",
              meeting: { startsAt: { gte: dayStart, lt: dayEnd } },
            },
            include: { meeting: { select: { kind: true, startsAt: true, useTheokot: true } } },
          }),
        ]);

        const studentCounts = new Map<string, number>();
        for (const u of [...used, ...released]) {
          studentCounts.set(u.sessionItemId, (studentCounts.get(u.sessionItemId) ?? 0) + (u._sum.quantity ?? 0));
        }
        const grocoOrderCounts = new Map<string, number>();
        for (const line of grocoOrdered) {
          grocoOrderCounts.set(line.sessionItemId, line._sum.quantity ?? 0);
        }

        items = buildSessionTurfRows({
          sessionItems: full.items,
          studentCounts,
          grocoOrderCounts,
          reservations,
          nl,
        });
        meetingDrinks = buildTurfDrinks(reservations);
      }
    } else {
      sessionDate = selected.date;
      const [reservations, products] = await Promise.all([
        prisma.meetingReservation.findMany({
          where: {
            status: "ACTIVE",
            meeting: { startsAt: { gte: dayStart, lt: dayEnd } },
          },
          include: { meeting: { select: { kind: true, startsAt: true, useTheokot: true } } },
        }),
        prisma.theokotProduct.findMany({
          select: { id: true, nameNl: true, order: true },
        }),
      ]);

      items = buildMeetingOnlyTurfRows({ reservations, products, nl });
      meetingDrinks = buildTurfDrinks(reservations);

      const seenMeetings = new Map<string, { label: string; time: string; startsAt: number }>();
      for (const reservation of reservations) {
        if (!isTheokotMeetingSandwich(reservation) && !reservation.drinkName) continue;
        const key = `${reservation.meeting.kind}:${reservation.meeting.startsAt.getTime()}`;
        if (seenMeetings.has(key)) continue;
        seenMeetings.set(key, {
          label: reservation.meeting.kind === "GROCOMEET" ? "Grocomeet" : "VTK Bureau",
          time: timeLabel(reservation.meeting.startsAt),
          startsAt: reservation.meeting.startsAt.getTime(),
        });
      }
      meetingSchedule = [...seenMeetings.values()]
        .sort((a, b) => a.startsAt - b.startsAt)
        .map(({ label, time }) => ({ label, time }));
    }
  }

  const hasSession = Boolean(selected?.sessionId);
  const hasGrocomeet = items.some((i) => i.grocomeet > 0);
  const hasBureau = items.some((i) => i.bureau > 0);
  const showTotal = hasSession || (hasGrocomeet && hasBureau);
  const totalSandwiches = items.reduce(
    (sum, i) => sum + i.students + i.grocomeet + i.bureau,
    0,
  );
  const meetingsSummary = selected ? meetingKindsLabel(selected.meetingKinds, nl) : "";
  const scheduleSummary =
    meetingSchedule.length > 0
      ? meetingSchedule.map((m) => `${m.label} (${m.time})`).join(" & ")
      : meetingsSummary;

  return (
    <div className="space-y-5">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #turf-print, #turf-print * { visibility: visible !important; }
          #turf-print { position: absolute; left: 0; top: 0; width: 100%; padding: 0; }
          .no-print { display: none !important; }
        }
        #turf-print table { width: 100%; border-collapse: collapse; }
        #turf-print th, #turf-print td { border: 1px solid #0A0F1F; padding: 8px 12px; text-align: left; }
        #turf-print th { background: #E6ECF5; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; }
        #turf-print td.num { text-align: center; font-variant-numeric: tabular-nums; width: 4rem; }
        #turf-print td.tally { width: 40%; }
        #turf-print td.check { width: 3rem; text-align: center; }
      `}</style>

      <div className="no-print space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          {days.length > 0 && (
            <SaleDayPicker
              base={base}
              label={nl ? "Dag" : "Day"}
              options={days.map((d) => ({
                value: d.ymd,
                label: turfDayOptionLabel(dayLabel(d.date), d, nl),
              }))}
              selected={selected ? selected.ymd : ""}
              showAll={showAll}
              path={path}
            />
          )}
          {olderCount > 0 && (
            <Link
              href={`${base}${path}?alles=1`}
              className="text-sm text-[#5c667f] underline underline-offset-2 hover:text-vtk-ink"
            >
              {nl
                ? `Toon ook de ${olderCount} oudere dag(en)`
                : `Also show the ${olderCount} older day(s)`}
            </Link>
          )}
          {(items.length > 0 || meetingDrinks.length > 0) && (
            <PrintButton label={nl ? "Print / Download" : "Print / Download"} />
          )}
        </div>

        {selected && !hasSession && (
          <div className="rounded-xl border border-vtk-blue/15 bg-vtk-blue-soft/45 px-4 py-3 text-sm text-[#34405e]">
            {nl
              ? `Geen gewone broodjesverkoop op deze dag — enkel bestellingen voor ${scheduleSummary}. Zolang er geen verkoopdag is aangemaakt, kan er nog besteld worden tot het begin van de vergadering.`
              : `No regular sandwich sale on this day — only orders for ${scheduleSummary}. Until a sale day is created, orders stay open until the meeting starts.`}
          </div>
        )}
      </div>

      {!selected && (
        <div className="vtk-basic-empty no-print">{nl ? "Nog geen verkoopdagen." : "No sale days yet."}</div>
      )}

      {selected && (
        <div id="turf-print">
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 22, fontWeight: 600, textTransform: "capitalize" }}>
              Theokot — {sessionDate ? dayLabel(sessionDate) : ""}
            </div>
            <div style={{ fontSize: 13, color: "#5c667f" }}>
              {totalSandwiches}{" "}
              {nl
                ? totalSandwiches === 1
                  ? "broodje"
                  : "broodjes"
                : totalSandwiches === 1
                  ? "sandwich"
                  : "sandwiches"}
              {!hasSession && scheduleSummary
                ? nl
                  ? ` · enkel ${scheduleSummary} (geen gewone verkoop)`
                  : ` · ${scheduleSummary} only (no regular sale)`
                : ""}
            </div>
          </div>
          {items.length === 0 ? (
            <p style={{ fontSize: 14, color: "#5c667f" }}>
              {meetingDrinks.length > 0
                ? nl
                  ? "Geen broodjes voor deze dag — enkel drankjes hieronder."
                  : "No sandwiches for this day — only drinks below."
                : nl
                  ? "Geen reservaties voor deze dag."
                  : "No reservations for this day."}
            </p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>{nl ? "Broodje" : "Sandwich"}</th>
                  {hasSession && <th className="num">{nl ? "Studenten" : "Students"}</th>}
                  {hasGrocomeet && <th className="num">GM</th>}
                  {hasBureau && <th className="num">{nl ? "Bureau" : "Bureau"}</th>}
                  {showTotal && <th className="num">{nl ? "Totaal" : "Total"}</th>}
                  <th className="tally">{nl ? "Gemaakt (turven)" : "Made (tally)"}</th>
                  <th className="check">✓</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    {hasSession && <td className="num">{i.students}</td>}
                    {hasGrocomeet && <td className="num">{i.grocomeet || ""}</td>}
                    {hasBureau && <td className="num">{i.bureau || ""}</td>}
                    {showTotal && <td className="num">{i.students + i.grocomeet + i.bureau}</td>}
                    <td className="tally">&nbsp;</td>
                    <td className="check">&nbsp;</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {(hasGrocomeet || hasBureau) && (
            <p style={{ marginTop: 10, fontSize: 13 }}>
              {hasSession
                ? nl
                  ? "De kolommen GM en Bureau gaan in een aparte doos."
                  : "The GM and Bureau columns go in a separate box."
                : nl
                  ? `Deze broodjes gaan in de doos voor ${meetingsSummary}.`
                  : `These sandwiches go in the box for ${meetingsSummary}.`}
            </p>
          )}

          {meetingDrinks.map((group) => (
            <div key={group.label} style={{ marginTop: 12, fontSize: 13 }}>
              <strong>{group.label} · {nl ? "drankjes" : "drinks"}:</strong>{" "}
              {group.drinks.map((drink) => `${drink.count}× ${drink.name}`).join(", ")}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
