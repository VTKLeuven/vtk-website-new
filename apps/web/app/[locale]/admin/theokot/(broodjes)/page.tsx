import { prisma } from "@vtk/db";
import { notFound, redirect } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { requireSession } from "@/lib/session";
import type { Locale } from "@vtk/i18n";
import { formatEuro } from "@/lib/theokot";
import { getTheokotConfig } from "@/lib/theokot-server";
import { usageForSessionItems } from "@/lib/meetings-server";
import { brusselsWallClock, brusselsYMD, shiftYMD } from "@/lib/brussels";
import { templateShiftPlan, THEOKOT_TEMPLATE_SLUG } from "@/lib/shift/templates";
import { getShiftTemplate, theokotPostFilter, theokotShiftPosts } from "@/lib/shift/templateStore";
import { SessionsManager, type AdminMeetingOnlyDay, type AdminSession } from "./SessionsManager";
import type { OfferingRow } from "./OfferingRows";
import { ACTIVE_THEOKOT_MEETING_WHERE, isTheokotMeetingSandwich } from "@/lib/theokotTurflijst";

import "@/app/design/vtk-basic.css";

/** Formatteert een Date naar Brussel-tijd volgens de opgegeven Intl-opties. */
function brussels(date: Date, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", ...opts }).format(date);
}
/** "HH:mm" in Brussel-tijd. */
function hhmm(date: Date): string {
  return brussels(date, { hour: "2-digit", minute: "2-digit", hour12: false });
}
/** "YYYY-MM-DD" in Brussel-tijd (voor date-inputs). */
function ymd(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
/** "YYYY-MM-DDTHH:mm" in Brussel-tijd (voor datetime-local inputs). */
function ymdhm(date: Date): string {
  return `${ymd(date)}T${hhmm(date)}`;
}

export default async function AdminTheokot({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const session = await requireSession(`${base}/inloggen?next=${base}/admin/theokot`);
  const has = (p: string) => session.user.isSuperAdmin || session.permissions.includes(p);
  const caps = { manage: has("theokot.manage"), pickup: has("theokot.pickup") };

  if (!caps.manage && !caps.pickup) {
    return <p className="text-sm text-zinc-500">{nl ? "Geen toegang." : "No access."}</p>;
  }
  // Wie enkel de balie mag bedienen start op de afhaalpagina.
  if (!caps.manage) redirect(`${base}/admin/theokot/afhalen`);

  // Toon sessies van gisteren tot in de toekomst. In Brussel-tijd en niet in de
  // tijdzone van de container, en één dag terug in plaats van twee (de oude
  // berekening trok er na het aftrekken van een etmaal nog een dag af).
  const yesterday = shiftYMD(brusselsYMD(new Date()), -1);
  const from = brusselsWallClock(yesterday.year, yesterday.month, yesterday.day, "00:00");
  const [sessions, config, products, shiftTemplate, meetingsWithOrders] = await Promise.all([
    prisma.theokotSession.findMany({
      where: { date: { gte: from } },
      orderBy: { date: "asc" },
      include: {
        items: { orderBy: { order: "asc" }, include: { _count: { select: { lines: true } } } },
        orders: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            status: true,
            totalCents: true,
            createdAt: true,
            user: { select: { name: true, rNumber: true } },
            releases: {
              orderBy: { sessionItem: { order: "asc" } },
              select: { quantity: true, sessionItem: { select: { nameNl: true, nameEn: true } } },
            },
            lines: {
              orderBy: { sessionItem: { order: "asc" } },
              select: { quantity: true, sessionItem: { select: { nameNl: true, nameEn: true } } },
            },
            voucherRedemption: { select: { id: true } },
          },
        },
        // De shiften die "Week aanmaken" voor deze dag zette, met hun
        // inschrijvingen: de verwijderpopup zegt wie er mee verdwijnt.
        shifts: { select: { _count: { select: { participants: true } } } },
        _count: { select: { orders: true, shifts: true } },
      },
    }),
    getTheokotConfig(),
    prisma.theokotProduct.findMany({ where: { active: true }, orderBy: { order: "asc" } }),
    getShiftTemplate(THEOKOT_TEMPLATE_SLUG),
    // Vergaderingen (grocomeet / VTK Bureau) met actieve Theokot-broodjes of
    // -drankjes vanaf gisteren: op dagen zonder verkoopdag tonen we ze apart
    // zodat niemand ze mist.
    prisma.meeting.findMany({
      where: { AND: [{ startsAt: { gte: from } }, ACTIVE_THEOKOT_MEETING_WHERE] },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        kind: true,
        startsAt: true,
        useTheokot: true,
        reservations: {
          where: { status: "ACTIVE" },
          select: { itemNameNl: true, external: true, drinkName: true },
        },
      },
    }),
  ]);

  // Hoeveel er van elk broodje al weg is. De aanbod-editor heeft dat nodig om
  // vooraf te kunnen zeggen hoeveel bestellingen sneuvelen wanneer iemand het
  // aantal verlaagt; de vergaderingen tellen mee, want ze komen uit dezelfde
  // voorraad.
  const itemIds = sessions.flatMap((s) => s.items.map((i) => i.id));
  const ordered = await usageForSessionItems(itemIds);

  // Theokot-shiften die niet door een verkoopweek gezet zijn (met de hand, of een
  // opkuis), per dag. "Week aanmaken" vinkt zo'n dag standaard uit, zodat er geen
  // tweede reeks bovenop komt.
  const otherShifts = await prisma.shift.findMany({
    where: {
      OR: theokotPostFilter(theokotShiftPosts(shiftTemplate)),
      startTime: { gte: from },
      theokotSessionId: null,
      manualGrantId: null,
    },
    select: { startTime: true },
  });
  const otherShiftsByDay: Record<string, number> = {};
  for (const shift of otherShifts) {
    const key = ymd(shift.startTime);
    otherShiftsByDay[key] = (otherShiftsByDay[key] ?? 0) + 1;
  }

  // In de taal van de pagina: dit stond in het Engels ("Monday 28 September")
  // op een Nederlandstalig scherm.
  const loc = nl ? "nl-BE" : "en-GB";
  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(loc, { timeZone: "Europe/Brussels", ...opts }).format(d).replace(/\./g, "");
  const dayFmt = (d: Date) => fmt(d, { weekday: "long", day: "numeric", month: "long" });
  // Enkel de eerste letter groot: "Ma 28 sep", niet "Ma 28 Sep".
  const shortDay = (d: Date) => {
    const text = fmt(d, { weekday: "short", day: "numeric", month: "short" });
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const moment = (d: Date) => `${fmt(d, { weekday: "short" })} ${hhmm(d)}`;
  // De maandag van de week waarin een dag valt, als "YYYY-MM-DD". De dagen
  // worden per week getoond, want zo worden ze ook aangemaakt.
  const mondayOf = (d: Date) => {
    const [y, m, day] = ymd(d).split("-").map(Number);
    const noon = Date.UTC(y, m - 1, day, 12);
    const back = (new Date(noon).getUTCDay() + 6) % 7;
    return new Date(noon - back * 86400000);
  };
  const now = new Date();

  const adminSessions: AdminSession[] = sessions.map((s) => ({
    id: s.id,
    dateLabel: dayFmt(s.date),
    shortLabel: shortDay(s.date),
    dateValue: ymd(s.date),
    weekStart: ymd(mondayOf(s.date)),
    weekLabel: nl
      ? `Week van ${fmt(mondayOf(s.date), { day: "numeric", month: "long" })}`
      : `Week of ${fmt(mondayOf(s.date), { day: "numeric", month: "long" })}`,
    pickupLabel: `${hhmm(s.pickupStart)}–${hhmm(s.pickupEnd)}`,
    orderWindowLabel: `${moment(s.orderOpenAt)} – ${moment(s.orderCloseAt)}`,
    status:
      s.pickupEnd <= now
        ? "past"
        : !s.isOpen
          ? "off"
          : now < s.orderOpenAt
            ? "upcoming"
            : now < s.orderCloseAt
              ? "ordering"
              : "pickup",
    isOpen: s.isOpen,
    pickupStart: hhmm(s.pickupStart),
    pickupEnd: hhmm(s.pickupEnd),
    orderCloseTime: hhmm(s.orderCloseAt),
    orderOpenAt: ymdhm(s.orderOpenAt),
    processed: s.processedAt !== null,
    orderCount: s._count.orders,
    shiftCount: s._count.shifts,
    shiftSignups: s.shifts.reduce((sum, shift) => sum + shift._count.participants, 0),
    // Wat de dag onverwijderbaar maakt: opgehaalde bestellingen en bestellingen
    // waarop al bonnetjes afgeboekt zijn. Allebei zijn ze echt gebeurd.
    pickedUpCount: s.orders.filter(
      (o) => o.status === "PICKED_UP" || o.voucherRedemption !== null,
    ).length,
    closed: s.pickupEnd <= new Date(),
    orders: s.orders.map((o) => ({
      id: o.id,
      userName: o.user.name,
      rNumber: o.user.rNumber ?? "",
      status: o.status,
      // Na de deadline vrijgegeven en nog niet overgenomen: niet van deze
      // persoon, wel nog aan hem gekoppeld voor de no-show.
      releasedLabel: o.releases
        .map((r) => `${r.quantity}\u00d7 ${nl ? r.sessionItem.nameNl : r.sessionItem.nameEn ?? r.sessionItem.nameNl}`)
        .join(", "),
      totalLabel: formatEuro(o.totalCents),
      itemsLabel: o.lines
        .map((l) => `${l.quantity}\u00d7 ${nl ? l.sessionItem.nameNl : l.sessionItem.nameEn ?? l.sessionItem.nameNl}`)
        .join(", "),
      // Opgehaald of met bonnetjes betaald: dat is echt gebeurd en gaat er niet
      // meer af.
      canRemove: o.status !== "PICKED_UP" && o.voucherRedemption === null,
    })),
    items: s.items.map((i) => ({
      id: i.id,
      nameNl: i.nameNl,
      nameEn: i.nameEn ?? "",
      priceEuro: (i.priceCents / 100).toFixed(2),
      quantity: i.quantity,
      isWeeklySpecial: i.isWeeklySpecial,
      imageKey: i.imageKey,
      badgeImageKey: i.badgeImageKey,
      ingredientsNl: i.ingredientsNl ?? "",
      ingredientsEn: i.ingredientsEn ?? "",
      hasLines: i._count.lines > 0,
      ordered: ordered.get(i.id) ?? 0,
    })),
  }));

  // Standaardaanbod (catalogus) + standaarduren als startpunt voor "week aanmaken".
  const defaultProducts: OfferingRow[] = products.map((p) => ({
    id: "",
    nameNl: p.nameNl,
    nameEn: p.nameEn ?? "",
    priceEuro: (p.priceCents / 100).toFixed(2),
    quantity: p.defaultQuantity,
    isWeeklySpecial: p.isWeeklySpecialSlot,
    imageKey: p.imageKey,
    badgeImageKey: p.badgeImageKey,
    ingredientsNl: p.ingredientsNl ?? "",
    ingredientsEn: p.ingredientsEn ?? "",
    hasLines: false,
    ordered: 0,
  }));
  const defaultHours = {
    pickupStart: config.pickupDefaultStart,
    pickupEnd: config.pickupDefaultEnd,
    orderCloseTime: config.cancelDeadline,
    orderOpenTime: config.orderOpenTime,
  };

  // Dagen met vergaderingsbroodjes of -drankjes maar zonder verkoopdag:
  // gegroepeerd per dag zodat ze gewoon als rij in hun weekkaart verschijnen.
  const sessionDays = new Set(sessions.map((s) => ymd(s.date)));
  const meetingOnlyByDay = new Map<
    string,
    {
      date: Date;
      latestStart: Date;
      kinds: Set<"GROCOMEET" | "BUREAU">;
      times: string[];
      orderCount: number;
    }
  >();
  for (const meeting of meetingsWithOrders) {
    const key = ymd(meeting.startsAt);
    if (sessionDays.has(key)) continue;
    const entry = meetingOnlyByDay.get(key) ?? {
      date: meeting.startsAt,
      latestStart: meeting.startsAt,
      kinds: new Set<"GROCOMEET" | "BUREAU">(),
      times: [],
      orderCount: 0,
    };
    if (meeting.startsAt > entry.latestStart) entry.latestStart = meeting.startsAt;
    entry.kinds.add(meeting.kind);
    entry.times.push(hhmm(meeting.startsAt));
    for (const reservation of meeting.reservations) {
      const hasSandwich = isTheokotMeetingSandwich({
        itemNameNl: reservation.itemNameNl,
        external: reservation.external,
        meeting: { kind: meeting.kind, useTheokot: meeting.useTheokot },
      });
      if (hasSandwich || reservation.drinkName) {
        entry.orderCount += 1;
      }
    }
    meetingOnlyByDay.set(key, entry);
  }
  const meetingOnlyDays: AdminMeetingOnlyDay[] = [...meetingOnlyByDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateValue, entry]) => {
      const monday = mondayOf(entry.date);
      const hasGm = entry.kinds.has("GROCOMEET");
      const hasBureau = entry.kinds.has("BUREAU");
      const meetingsLabel =
        hasGm && hasBureau
          ? nl
            ? "Enkel GM & Bureau"
            : "GM & Bureau only"
          : hasGm
            ? nl
              ? "Enkel Grocomeet"
              : "Grocomeet only"
            : nl
              ? "Enkel VTK Bureau"
              : "VTK Bureau only";
      return {
        dateValue,
        dateLabel: dayFmt(entry.date),
        shortLabel: shortDay(entry.date),
        weekStart: ymd(monday),
        weekLabel: nl
          ? `Week van ${fmt(monday, { day: "numeric", month: "long" })}`
          : `Week of ${fmt(monday, { day: "numeric", month: "long" })}`,
        timeLabel: [...new Set(entry.times)].join(" · "),
        orderWindowLabel: nl ? `tot ${moment(entry.latestStart)}` : `until ${moment(entry.latestStart)}`,
        meetingsLabel,
        orderCount: entry.orderCount,
        past: entry.latestStart <= now,
      };
    });

  // Eerstvolgende maandag (Brussel) als default voor "week aanmaken".
  const todayYmd = ymd(new Date()).split("-").map(Number);
  const todayNoonUtc = Date.UTC(todayYmd[0], todayYmd[1] - 1, todayYmd[2], 12);
  const dow = new Date(todayNoonUtc).getUTCDay(); // 0=zo..6=za
  const daysToMonday = ((8 - dow) % 7) || 7;
  const nextMonday = ymd(new Date(todayNoonUtc + daysToMonday * 86400000));

  return (
    <div className="space-y-5">
      <SessionsManager
        nl={nl}
        sessions={adminSessions}
        meetingOnlyDays={meetingOnlyDays}
        nextMonday={nextMonday}
        defaultProducts={defaultProducts}
        defaultHours={defaultHours}
        shiftPlan={shiftTemplate ? templateShiftPlan(shiftTemplate, nl) : []}
        otherShiftsByDay={otherShiftsByDay}
        canEditShiftTemplates={has("shift.templates")}
      />
    </div>
  );
}
