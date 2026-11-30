import Link from "@/components/ui/Link";
import { prisma } from "@vtk/db";
import type { TheokotOrderStatus } from "@prisma/client";
import { Card } from "@vtk/ui";
import type { Locale } from "@vtk/i18n";
import { brusselsTimeOnDay, formatEuro } from "@/lib/theokot";
import { brusselsWallClock, brusselsYMD, shiftYMD } from "@/lib/brussels";
import { getTheokotConfig } from "@/lib/theokot-server";
import { formatVoucherCount, formatVouchers } from "@/lib/shift/rewards";
import { mostExpensiveSandwichCents } from "@/lib/theokot-pickup";
import {
  processSessionNoShowsAction,
  purgeFinishedSessionAction,
  unwaiveSessionNoShowsAction,
  waiveSessionNoShowsAction,
} from "@/app/actions/theokot";
import { DeleteButton } from "@/components/ui/DeleteIconButton";
import { SaveForm } from "@/components/ui/SaveForm";
import { SaleDayPicker } from "../turflijst/SaleDayPicker";

import "@/app/design/vtk-basic.css";

/**
 * Het overzicht per verkoopdag: wie er nog moet komen, wie al opgehaald heeft
 * en wie niet kwam. Aan de balie zie je enkel de persoon die voor je staat; hier
 * zie je de hele dag.
 *
 * Voor wie Theokot beheert komt daar het geld bij (wat opgehaald werd, niet wat
 * besteld werd: een no-show brengt niets op), de medewerkersbonnetjes, de knop
 * "Er liep iets mis" (en die terugdraaien), het wissen van een voorbije dag en
 * de historiek van alle verkoopdagen. Een shifter met
 * enkel `theokot.pickup` ziet de lijsten, niet de cijfers.
 *
 * Staat op twee adressen: in de admin (`/admin/theokot/overzicht`) en op de
 * balie-pc (`/theokot/balie/overzicht`), daar altijd zonder `manage`. Elke
 * pagina controleert zelf de toegang en geeft `caps` en haar eigen `path` mee.
 */

type SessionTotals = {
  orders: number;
  pickedUp: number;
  pickedUpCents: number;
  reserved: number;
  noShows: number;
  /** Hoeveel bonnetjes er afgeboekt werden, niet hoeveel keer: een broodje kan 2,5 kosten. */
  vouchers: number;
  voucherCents: number;
  /**
   * Bestellingen van grocos in de doos van de grocomeet. Die komen niet langs
   * de balie en worden er niet betaald, dus ze staan buiten alle andere tellers.
   */
  grocomeet: number;
};

const EMPTY_TOTALS: SessionTotals = {
  orders: 0,
  pickedUp: 0,
  pickedUpCents: 0,
  reserved: 0,
  noShows: 0,
  vouchers: 0,
  voucherCents: 0,
  grocomeet: 0,
};


export async function TheokotOverview({
  locale,
  date,
  caps,
  path,
}: {
  locale: Locale;
  date?: string;
  caps: { manage: boolean; pickup: boolean };
  /** Het adres van deze pagina zonder taal, voor de dagkiezer en de historiek. */
  path: string;
}) {
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const now = new Date();
  const tag = nl ? "nl-BE" : "en-GB";
  const ymd = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Brussels",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  const dayLabel = (d: Date) =>
    new Intl.DateTimeFormat(tag, {
      timeZone: "Europe/Brussels",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  const shortDay = (d: Date) =>
    new Intl.DateTimeFormat(tag, {
      timeZone: "Europe/Brussels",
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    })
      .format(d)
      .replace(/\./g, "");
  const time = (d: Date) =>
    new Intl.DateTimeFormat(tag, { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit" }).format(d);

  const [sessions, grouped, releasedNoShows, redemptions, config] = await Promise.all([
    prisma.theokotSession.findMany({
      orderBy: { date: "desc" },
      select: {
        id: true,
        date: true,
        isOpen: true,
        pickupStart: true,
        pickupEnd: true,
        processedAt: true,
        noShowsWaivedAt: true,
      },
    }),
    prisma.theokotOrder.groupBy({
      by: ["sessionId", "status", "grocomeetId"],
      // Helemaal vrijgegeven na de deadline: niets meer om op te halen of te
      // betalen, dus ook geen bestelling die nog wacht.
      where: { NOT: { status: "RESERVED", lines: { none: {} } } },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
    // Opgehaald, maar vrijgegeven broodjes bleven liggen: ook een no-show
    // (`NO_SHOW_WHERE`). Een `NO_SHOW` met die markering telt hierboven al.
    prisma.theokotOrder.groupBy({
      by: ["sessionId"],
      where: { status: "PICKED_UP", releaseNoShowAt: { not: null } },
      _count: { _all: true },
    }),
    caps.manage
      ? prisma.theokotVoucherRedemption.findMany({
          select: {
            amount: true,
            order: {
              select: { sessionId: true, status: true, lines: { select: { unitPriceCents: true } } },
            },
          },
        })
      : Promise.resolve([]),
    getTheokotConfig(),
  ]);

  const totals = new Map<string, SessionTotals>();
  const totalsFor = (id: string) => {
    let row = totals.get(id);
    if (!row) totals.set(id, (row = { ...EMPTY_TOTALS }));
    return row;
  };
  for (const group of grouped) {
    const row = totalsFor(group.sessionId);
    const count = group._count._all;
    if (group.grocomeetId !== null) {
      if (group.status !== "CANCELLED") row.grocomeet += count;
      continue;
    }
    if (group.status !== "CANCELLED") row.orders += count;
    if (group.status === "PICKED_UP") {
      row.pickedUp += count;
      row.pickedUpCents += group._sum.totalCents ?? 0;
    }
    if (group.status === "RESERVED") row.reserved += count;
    if (group.status === "NO_SHOW") row.noShows += count;
  }
  for (const group of releasedNoShows) totalsFor(group.sessionId).noShows += group._count._all;
  for (const { amount, order } of redemptions) {
    const row = totalsFor(order.sessionId);
    row.vouchers += amount;
    // Enkel wat ook echt over de toog ging, telt mee in het geld.
    if (order.status === "PICKED_UP") row.voucherCents += mostExpensiveSandwichCents(order.lines);
  }

  // Zonder gekozen dag: vandaag, anders de laatste die voorbij is, anders de
  // eerstvolgende. Dat is de dag waar iemand die hier kijkt naar zoekt.
  const today = ymd(now);
  const selected =
    sessions.find((s) => ymd(s.date) === date) ??
    sessions.find((s) => ymd(s.date) === today) ??
    sessions.find((s) => ymd(s.date) < today) ??
    sessions.at(-1);

  const orders = selected
    ? await prisma.theokotOrder.findMany({
        where: { sessionId: selected.id, status: { not: "CANCELLED" } },
        include: {
          user: { select: { name: true, rNumber: true } },
          pickedUpBy: { select: { name: true } },
          pickedUpByDevice: { select: { label: true } },
          voucherRedemption: { select: { amount: true } },
          // Betaald op de SumUp Solo van de balie-pc; SumUp blijft de bron voor het geld.
          cardPayments: {
            where: { status: "SUCCESSFUL" },
            select: { id: true, extraCents: true, note: true },
            take: 1,
          },
          lines: {
            include: { sessionItem: { select: { nameNl: true, nameEn: true, order: true } } },
          },
          releases: {
            include: { sessionItem: { select: { nameNl: true, nameEn: true, order: true } } },
          },
        },
        orderBy: { user: { name: "asc" } },
      })
    : [];

  // Losse bedragen op de SumUp (een drankje, zonder bestelling) van die dag. Niet
  // "plus 24 uur": op de dagen dat de klok verspringt, schuift dat een uur.
  const directPayments = selected
    ? await (() => {
        const next = shiftYMD(brusselsYMD(selected.date), 1);
        return prisma.theokotCardPayment.findMany({
          where: {
            orderId: null,
            status: "SUCCESSFUL",
            createdAt: {
              gte: brusselsTimeOnDay(selected.date, "00:00"),
              lt: brusselsWallClock(next.year, next.month, next.day, "00:00"),
            },
          },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            amountCents: true,
            note: true,
            createdAt: true,
            device: { select: { label: true } },
            startedBy: { select: { name: true } },
          },
        });
      })()
    : [];

  const byStatus = (status: TheokotOrderStatus) =>
    orders.filter((order) => order.status === status && order.grocomeetId === null);
  const grocomeetOrders = orders.filter((order) => order.grocomeetId !== null);
  // Helemaal vrijgegeven: er ligt niets meer op deze naam.
  const reserved = byStatus("RESERVED").filter((order) => order.lines.length > 0);
  const pickedUp = byStatus("PICKED_UP").sort(
    (a, b) => (b.pickedUpAt?.getTime() ?? 0) - (a.pickedUpAt?.getTime() ?? 0),
  );
  // Dezelfde no-shows als `NO_SHOW_WHERE`: ook wie zijn eigen deel ophaalde maar
  // vrijgegeven broodjes liet liggen.
  const noShows = orders.filter(
    (order) => order.grocomeetId === null && (order.status === "NO_SHOW" || order.releaseNoShowAt !== null),
  );
  // Opgehaald met overschot: in de no-showlijst staat wat bleef liggen, niet wat
  // over de toog ging.
  const leftover = (order: (typeof orders)[number]) => order.status === "PICKED_UP" && order.releaseNoShowAt !== null;
  // Wat "Er liep iets mis" terugdraaien teweegbrengt: welke no-shows weer
  // meetellen en wie daardoor alsnog een mail krijgt (verwerkt terwijl de dag
  // aangeduid stond). Dezelfde grenzen als `unwaiveSessionNoShows`.
  const waivedAt = selected?.noShowsWaivedAt ?? null;
  const waivedHere = waivedAt
    ? noShows.filter((order) => order.noShowWaivedAt !== null && order.noShowWaivedAt >= waivedAt)
    : [];
  const unmailed = waivedAt
    ? waivedHere.filter((order) => order.noShowProcessedAt !== null && order.noShowProcessedAt >= waivedAt).length
    : 0;
  const selectedTotals = selected ? (totals.get(selected.id) ?? EMPTY_TOTALS) : EMPTY_TOTALS;
  const pickupOver = selected ? selected.pickupEnd <= now : false;
  const started = selected ? selected.pickupStart <= now : false;

  const itemsLabel = (order: (typeof orders)[number], source: "lines" | "releases" = "lines") =>
    [...(source === "lines" ? order.lines : order.releases)]
      .sort((a, b) => a.sessionItem.order - b.sessionItem.order)
      .map((line) => `${line.quantity}× ${nl ? line.sessionItem.nameNl : line.sessionItem.nameEn ?? line.sessionItem.nameNl}`)
      .join(", ");

  const history = sessions.filter((s) => {
    const row = totals.get(s.id);
    return ymd(s.date) <= today && (s.isOpen || (row?.orders ?? 0) > 0);
  });
  const grand = history.reduce<SessionTotals>((sum, s) => {
    const row = totals.get(s.id) ?? EMPTY_TOTALS;
    return {
      orders: sum.orders + row.orders,
      pickedUp: sum.pickedUp + row.pickedUp,
      pickedUpCents: sum.pickedUpCents + row.pickedUpCents,
      reserved: sum.reserved + row.reserved,
      noShows: sum.noShows + row.noShows,
      vouchers: sum.vouchers + row.vouchers,
      voucherCents: sum.voucherCents + row.voucherCents,
      grocomeet: sum.grocomeet + row.grocomeet,
    };
  }, EMPTY_TOTALS);

  const th = "px-4 py-2 font-semibold";
  const td = "px-4 py-2.5 align-top";
  const num = "px-4 py-2.5 text-right tabular-nums align-top";

  return (
    <div className="space-y-5">

      {config.noShowPaused && caps.manage ? (
        <div className="vtk-basic-alert vtk-basic-alert-warning">
          <div className="vtk-basic-alert-text">
            {nl
              ? "De no-show-verwerking staat gepauzeerd: wie niet ophaalt, krijgt geen mail en telt niet mee voor een ban."
              : "No-show processing is paused: people who don't pick up get no email and don't count towards a ban."}
          </div>
        </div>
      ) : null}

      {!selected ? (
        <Card className="p-5">
          <p className="text-sm text-[#5c667f]">
            {nl ? "Er zijn nog geen verkoopdagen." : "There are no sale days yet."}
          </p>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <SaleDayPicker
              base={base}
              path={path}
              id="overview-sale-day"
              label={nl ? "Verkoopdag" : "Sale day"}
              options={sessions.map((s) => ({ value: ymd(s.date), label: dayLabel(s.date) }))}
              selected={ymd(selected.date)}
              showAll={false}
            />
            <p className="text-sm text-[#5c667f]">
              {nl ? "Afhalen" : "Pickup"} {time(selected.pickupStart)}–{time(selected.pickupEnd)}
              {selected.isOpen ? "" : nl ? " · gesloten" : " · closed"}
            </p>
          </div>

          <Card className="p-5">
            <dl className="flex flex-wrap gap-x-8 gap-y-3">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                  {nl ? "Bestellingen" : "Orders"}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">{selectedTotals.orders}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                  {nl ? "Opgehaald" : "Picked up"}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">{selectedTotals.pickedUp}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                  {pickupOver ? (nl ? "Nog niet opgehaald" : "Not picked up yet") : nl ? "Nog te komen" : "Still to come"}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">{selectedTotals.reserved}</dd>
              </div>
              {selectedTotals.noShows > 0 ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                    {nl ? "No-shows" : "No-shows"}
                  </dt>
                  <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">{selectedTotals.noShows}</dd>
                </div>
              ) : null}
              {selectedTotals.grocomeet > 0 ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                    {nl ? "In de GM-doos" : "In the GM box"}
                  </dt>
                  <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">{selectedTotals.grocomeet}</dd>
                </div>
              ) : null}
              {caps.manage ? (
                <>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                      {nl ? "Opbrengst" : "Revenue"}
                    </dt>
                    <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">
                      {formatEuro(selectedTotals.pickedUpCents)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                      {nl ? "Digitale bonnetjes" : "Digital vouchers"}
                    </dt>
                    <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">
                      {formatVouchers(selectedTotals.vouchers, nl ? "nl" : "en")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
                      {nl ? "Aan de balie" : "At the counter"}
                    </dt>
                    <dd className="text-2xl font-semibold tabular-nums text-vtk-ink">
                      {formatEuro(selectedTotals.pickedUpCents - selectedTotals.voucherCents)}
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>
            {caps.manage ? (
              <p className="mt-3 text-sm text-[#5c667f]">
                {nl
                  ? `Opbrengst is wat opgehaald werd; niet-opgehaalde broodjes tellen niet mee. Bonnetjes betalen één broodje, dus aan de balie is de opbrengst min ${formatEuro(selectedTotals.voucherCents)} aan bonnetjes.${selectedTotals.grocomeet > 0 ? " Wat in de GM-doos zit, staat hier niet in: dat wordt bij de grocomeet afgerekend." : ""}`
                  : `Revenue is what was picked up; sandwiches that were not collected don't count. Vouchers pay for one sandwich, so at the counter is revenue minus ${formatEuro(selectedTotals.voucherCents)} in vouchers.${selectedTotals.grocomeet > 0 ? " What is in the GM box is not included: that is settled at the grocomeet." : ""}`}
              </p>
            ) : null}
          </Card>

          {caps.manage && started ? (
            selected.noShowsWaivedAt ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vtk-blue/12 bg-vtk-blue-soft/50 px-4 py-3">
                <p className="text-sm text-vtk-ink">
                  {nl
                    ? `Voor deze dag liep er iets mis: de no-shows tellen niet mee en krijgen geen mail (aangeduid op ${shortDay(selected.noShowsWaivedAt)}).`
                    : `Something went wrong on this day: its no-shows don't count and get no email (marked on ${shortDay(selected.noShowsWaivedAt)}).`}
                </p>
                <DeleteButton
                  action={unwaiveSessionNoShowsAction}
                  fields={{ sessionId: selected.id }}
                  title={nl ? "No-shows weer laten meetellen?" : "Count this day's no-shows again?"}
                  description={
                    selected.processedAt
                      ? nl
                        ? `De ${waivedHere.length} no-show(s) van ${dayLabel(selected.date)} tellen weer mee voor een ban, alsof de dag nooit aangeduid was. ${
                            unmailed > 0
                              ? config.noShowPaused
                                ? `${unmailed} van hen kregen geen mail; omdat de no-show-verwerking gepauzeerd staat, blijven die buiten beschouwing. `
                                : `${unmailed} van hen kregen door de aanduiding geen no-showmail; die vertrekt nu alsnog. `
                              : ""
                          }Een automatische ban die de aanduiding ophief, gaat opnieuw in, en wie nu de drempel haalt, krijgt een ban.`
                        : `The ${waivedHere.length} no-show(s) of ${dayLabel(selected.date)} count towards a ban again, as if the day was never marked. ${
                            unmailed > 0
                              ? config.noShowPaused
                                ? `${unmailed} of them got no email; because no-show processing is paused, those stay out of it. `
                                : `${unmailed} of them got no no-show email because of the mark; it is sent now. `
                              : ""
                          }An automatic ban lifted by the mark takes effect again, and anyone who now reaches the threshold is banned.`
                      : nl
                        ? `Wie op ${dayLabel(selected.date)} niet ophaalt, telt weer mee voor een ban en krijgt zoals gewoonlijk een no-showmail wanneer de dag verwerkt wordt.`
                        : `Whoever doesn't pick up on ${dayLabel(selected.date)} counts towards a ban again and gets the usual no-show email once the day is processed.`
                  }
                  confirmLabel={nl ? "Weer laten meetellen" : "Count again"}
                  cancelLabel={nl ? "Annuleren" : "Cancel"}
                  successMessage={nl ? "De no-shows van deze dag tellen weer mee" : "This day's no-shows count again"}
                  errorMessages={
                    nl
                      ? { SESSION_NOT_FOUND: "Deze verkoopdag bestaat niet meer." }
                      : { SESSION_NOT_FOUND: "This sale day no longer exists." }
                  }
                  errorFallback={nl ? "Terugdraaien is niet gelukt." : "Undoing did not work."}
                >
                  {nl ? "Ongedaan maken" : "Undo"}
                </DeleteButton>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vtk-blue/12 px-4 py-3">
                <p className="text-sm text-[#5c667f]">
                  {selected.processedAt
                    ? nl
                      ? `No-shows van deze dag zijn verwerkt op ${shortDay(selected.processedAt)}. Liep er toch iets mis? Dan kan je ze alsnog laten vallen.`
                      : `This day's no-shows were processed on ${shortDay(selected.processedAt)}. Did something go wrong? You can still drop them.`
                    : pickupOver
                      ? nl
                        ? `De afhaal is voorbij (${reserved.length} bestelling(en) nog niet opgehaald). Je kan de no-shows nu meteen verwerken.`
                        : `Pickup is over (${reserved.length} order(s) not yet picked up). You can process no-shows now.`
                      : nl
                        ? "Liep er iets mis op deze dag (de balie lag plat, een verkeerd afhaaluur)? Dan hoort niemand hier een no-show voor te krijgen."
                        : "Did something go wrong on this day (the counter was down, a wrong pickup time)? Then nobody should get a no-show for it."}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {!selected.processedAt && pickupOver ? (
                    <SaveForm
                      action={processSessionNoShowsAction}
                      submitLabel={nl ? "No-shows nu verwerken" : "Process no-shows now"}
                      submitVariant="secondary"
                      submitSize="sm"
                      savingLabel={nl ? "Bezig..." : "Processing..."}
                      savedMessage={nl ? "No-shows verwerkt" : "No-shows processed"}
                      confirmSubmit={{
                        title: nl ? "No-shows nu verwerken?" : "Process no-shows now?",
                        description: nl
                          ? `De ${reserved.length} nog niet-opgehaalde bestelling(en) worden geboekt als no-show en die studenten krijgen een waarschuwingsmail.`
                          : `The ${reserved.length} uncollected order(s) will be booked as no-show and those students will receive a warning email.`,
                        confirmLabel: nl ? "No-shows verwerken" : "Process no-shows",
                        cancelLabel: nl ? "Annuleren" : "Cancel",
                      }}
                      errorMessages={
                        nl
                          ? {
                              SESSION_NOT_FOUND: "Deze verkoopdag bestaat niet meer.",
                              SESSION_NOT_ENDED: "De afhaal is nog niet afgelopen.",
                            }
                          : {
                              SESSION_NOT_FOUND: "This sale day no longer exists.",
                              SESSION_NOT_ENDED: "Pickup has not ended yet.",
                            }
                      }
                      fallbackErrorMessage={nl ? "Verwerken mislukt." : "Processing failed."}
                    >
                      <input type="hidden" name="sessionId" value={selected.id} />
                    </SaveForm>
                  ) : null}
                  <DeleteButton
                    action={waiveSessionNoShowsAction}
                    fields={{ sessionId: selected.id }}
                    title={nl ? "No-shows van deze dag laten vallen?" : "Drop this day's no-shows?"}
                    description={
                      selected.processedAt
                        ? nl
                          ? `De ${noShows.length} no-show(s) van ${dayLabel(selected.date)} tellen niet meer mee voor een ban. Een automatische ban die daardoor onder de drempel zakt, wordt opgeheven; een ban die je zelf uitsprak, blijft. De no-showmails zijn al vertrokken en kunnen niet teruggehaald worden. De bestellingen blijven als niet opgehaald staan.`
                          : `The ${noShows.length} no-show(s) of ${dayLabel(selected.date)} no longer count towards a ban. An automatic ban that falls below the threshold because of it is lifted; a ban you set yourself stays. The no-show emails have already been sent and cannot be recalled. The orders stay booked as not picked up.`
                        : nl
                          ? `Wie op ${dayLabel(selected.date)} niet ophaalt, krijgt geen no-showmail en telt niet mee voor een ban. De bestellingen worden wel als niet opgehaald geboekt, zodat de cijfers kloppen.`
                          : `Whoever doesn't pick up on ${dayLabel(selected.date)} gets no no-show email and doesn't count towards a ban. The orders are still booked as not picked up, so the figures stay right.`
                    }
                    confirmLabel={nl ? "No-shows laten vallen" : "Drop no-shows"}
                    cancelLabel={nl ? "Annuleren" : "Cancel"}
                    successMessage={nl ? "De no-shows van deze dag tellen niet meer mee" : "This day's no-shows no longer count"}
                    errorMessages={
                      nl
                        ? { SESSION_NOT_FOUND: "Deze verkoopdag bestaat niet meer." }
                        : { SESSION_NOT_FOUND: "This sale day no longer exists." }
                    }
                    errorFallback={nl ? "De no-shows konden niet weggenomen worden." : "The no-shows could not be dropped."}
                  >
                    {nl ? "Er liep iets mis" : "Something went wrong"}
                  </DeleteButton>
                </div>
              </div>
            )
          ) : null}

          <OrderTable
            title={pickupOver ? (nl ? "Nog niet opgehaald" : "Not picked up yet") : nl ? "Nog te komen" : "Still to come"}
            empty={nl ? "Iedereen is langs geweest." : "Everyone has been."}
            nl={nl}
            rows={reserved.map((order) => ({
              id: order.id,
              name: order.user.name,
              rNumber: order.user.rNumber,
              items: itemsLabel(order),
              total: formatEuro(order.totalCents),
              extra: null,
            }))}
            extraHeading={null}
            classes={{ th, td, num }}
          />

          <OrderTable
            title={nl ? "Opgehaald" : "Picked up"}
            empty={nl ? "Nog niemand heeft opgehaald." : "Nobody has picked up yet."}
            nl={nl}
            rows={pickedUp.map((order) => ({
              id: order.id,
              name: order.user.name,
              rNumber: order.user.rNumber,
              items: itemsLabel(order),
              total: formatEuro(order.totalCents),
              extra: (
                <span className="text-[#5c667f]">
                  {order.pickedUpAt ? time(order.pickedUpAt) : "–"}
                  {order.pickedUpBy ? ` · ${order.pickedUpBy.name}` : ""}
                  {order.pickedUpByDevice ? ` · ${order.pickedUpByDevice.label}` : ""}
                  {order.voucherRedemption ? (
                    <span className="ml-2 rounded-full bg-vtk-blue-soft px-2 py-0.5 text-xs font-medium text-vtk-ink">
                      {formatVoucherCount(order.voucherRedemption.amount, nl ? "nl" : "en")}
                    </span>
                  ) : null}
                  {order.cardPayments[0] ? (
                    <span className="ml-2 rounded-full bg-vtk-blue-soft px-2 py-0.5 text-xs font-medium text-vtk-ink">
                      {nl ? "kaart" : "card"}
                      {order.cardPayments[0].extraCents > 0
                        ? ` + ${formatEuro(order.cardPayments[0].extraCents)}${order.cardPayments[0].note ? ` ${order.cardPayments[0].note}` : ""}`
                        : ""}
                    </span>
                  ) : null}
                </span>
              ),
            }))}
            extraHeading={nl ? "Om, door" : "At, by"}
            classes={{ th, td, num }}
          />

          {grocomeetOrders.length > 0 ? (
            <OrderTable
              title={nl ? "In de doos van de grocomeet" : "In the grocomeet box"}
              empty=""
              nl={nl}
              rows={grocomeetOrders.map((order) => ({
                id: order.id,
                name: order.user.name,
                rNumber: order.user.rNumber,
                items: itemsLabel(order),
                total: formatEuro(order.totalCents),
                extra: (
                  <span className="text-[#5c667f]">
                    {order.status === "PICKED_UP"
                      ? nl
                        ? "meegegeven"
                        : "handed over"
                      : nl
                        ? "nog te maken"
                        : "still to make"}
                  </span>
                ),
              }))}
              extraHeading={nl ? "Status" : "Status"}
              classes={{ th, td, num }}
            />
          ) : null}

          {noShows.length > 0 ? (
            <OrderTable
              title={nl ? "Niet opgehaald" : "Not picked up"}
              empty=""
              nl={nl}
              rows={noShows.map((order) => ({
                id: order.id,
                name: order.user.name,
                rNumber: order.user.rNumber,
                items: itemsLabel(order, leftover(order) ? "releases" : "lines"),
                total: formatEuro(
                  leftover(order)
                    ? order.releases.reduce((sum, r) => sum + r.quantity * r.unitPriceCents, 0)
                    : order.totalCents,
                ),
                extra:
                  order.noShowWaivedAt || order.releaseNoShowAt ? (
                    <span className="flex flex-wrap gap-1">
                      {order.releaseNoShowAt ? (
                        <span className="rounded-full bg-vtk-blue-soft px-2 py-0.5 text-xs font-medium text-vtk-ink">
                          {nl ? "vrijgegeven, niet overgenomen" : "released, not taken over"}
                        </span>
                      ) : null}
                      {order.noShowWaivedAt ? (
                        <span className="rounded-full bg-vtk-blue-soft px-2 py-0.5 text-xs font-medium text-vtk-ink">
                          {nl ? "telt niet mee" : "not counted"}
                        </span>
                      ) : null}
                    </span>
                  ) : null,
              }))}
              extraHeading=""
              classes={{ th, td, num }}
            />
          ) : null}

          {directPayments.length > 0 ? (
            <section className="space-y-2">
              <h2 className="flex items-baseline gap-2 text-lg font-semibold text-vtk-ink">
                {nl ? "Losse bedragen op de SumUp" : "Separate amounts on the SumUp"}
                <span className="text-sm font-normal tabular-nums text-vtk-muted">{directPayments.length}</span>
              </h2>
              <Card className="relative overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-vtk-blue-soft text-left">
                    <tr>
                      <th className={th}>{nl ? "Uur" : "Time"}</th>
                      <th className={th}>{nl ? "Waarvoor" : "What for"}</th>
                      <th className={`${th} !text-right`}>{nl ? "Bedrag" : "Amount"}</th>
                      <th className={th}>{nl ? "Door" : "By"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {directPayments.map((payment) => (
                      <tr key={payment.id} className="border-t border-zinc-200">
                        <td className={`${td} tabular-nums`}>{time(payment.createdAt)}</td>
                        <td className={td}>{payment.note ?? "–"}</td>
                        <td className={num}>{formatEuro(payment.amountCents)}</td>
                        <td className={`${td} text-vtk-muted`}>
                          {payment.startedBy?.name ?? payment.device?.label ?? "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </section>
          ) : null}

          {caps.manage && pickupOver ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vtk-blue/12 px-4 py-3">
              <p className="text-sm text-[#5c667f]">
                {nl
                  ? "Was dit een testdag, of klopt deze dag niet? Wis ze dan uit de historiek en de statistieken."
                  : "Was this a test day, or is this day wrong? Then erase it from the history and the statistics."}
              </p>
              <DeleteButton
                action={purgeFinishedSessionAction}
                fields={{ sessionId: selected.id }}
                title={nl ? "Verkoopdag wissen?" : "Erase this sale day?"}
                description={
                  nl
                    ? `${dayLabel(selected.date)} verdwijnt met haar aanbod en haar ${selectedTotals.orders} bestelling(en), waarvan ${selectedTotals.pickedUp} opgehaald, uit de historiek, het overzicht en de statistieken. Dat kan niet ongedaan gemaakt worden. Er vertrekt geen mail. De no-shows van die dag tellen niet meer mee, en een automatische ban die daardoor onder de drempel zakt, wordt opgeheven. Bonnetjes die op die dag afgeboekt werden, blijven uitgegeven. De andere verkoopdagen blijven onaangeroerd.`
                    : `${dayLabel(selected.date)} disappears with its offering and its ${selectedTotals.orders} order(s), ${selectedTotals.pickedUp} of them picked up, from the history, the overview and the statistics. This cannot be undone. No email is sent. The day's no-shows no longer count, and an automatic ban that falls below the threshold because of it is lifted. Vouchers redeemed that day stay spent. The other sale days are untouched.`
                }
                confirmLabel={nl ? "Verkoopdag wissen" : "Erase sale day"}
                cancelLabel={nl ? "Annuleren" : "Cancel"}
                successMessage={nl ? "Verkoopdag gewist" : "Sale day erased"}
                errorMessages={
                  nl
                    ? {
                        SESSION_NOT_FOUND: "Deze verkoopdag bestaat niet meer.",
                        SESSION_NOT_OVER: "Deze dag is nog niet voorbij; een komende dag verwijder je bij Sessies.",
                      }
                    : {
                        SESSION_NOT_FOUND: "This sale day no longer exists.",
                        SESSION_NOT_OVER: "This day is not over yet; remove an upcoming day under Sessions.",
                      }
                }
                errorFallback={nl ? "Wissen is niet gelukt." : "Erasing did not work."}
              >
                {nl ? "Verkoopdag wissen" : "Erase sale day"}
              </DeleteButton>
            </div>
          ) : null}
        </>
      )}

      {caps.manage && history.length > 0 ? (
        <section className="space-y-3" aria-labelledby="theokot-history">
          <div>
            <h2 id="theokot-history" className="text-xl font-semibold text-vtk-ink">
              {nl ? "Alle verkoopdagen" : "All sale days"}
            </h2>
            <p className="mt-1 text-sm text-[#5c667f]">
              {nl
                ? "Opbrengst is wat opgehaald werd. Digitale bonnetjes: hoeveel medewerkersbonnetjes er die dag afgeboekt werden, halve inbegrepen. Aan de balie: de opbrengst min wat de bonnetjes dekten. Klik een dag voor de lijsten."
                : "Revenue is what was picked up. Digital vouchers: how many staff vouchers were deducted that day, halves included. At the counter: revenue minus what the vouchers covered. Click a day for its lists."}
            </p>
          </div>
          <Card className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-vtk-blue-soft text-left">
                <tr>
                  <th className={th}>{nl ? "Dag" : "Day"}</th>
                  <th className={`${th} !text-right`}>{nl ? "Bestellingen" : "Orders"}</th>
                  <th className={`${th} !text-right`}>{nl ? "Opgehaald" : "Picked up"}</th>
                  <th className={`${th} !text-right`}>{nl ? "Niet opgehaald" : "Not picked up"}</th>
                  <th className={`${th} !text-right`}>{nl ? "Opbrengst" : "Revenue"}</th>
                  <th className={`${th} !text-right`}>{nl ? "Digitale bonnetjes" : "Digital vouchers"}</th>
                  <th className={`${th} !text-right`}>{nl ? "Aan de balie" : "At the counter"}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((s) => {
                  const row = totals.get(s.id) ?? EMPTY_TOTALS;
                  const isSelected = s.id === selected?.id;
                  return (
                    <tr
                      key={s.id}
                      className={`relative border-t border-zinc-200 hover:bg-vtk-blue-soft/40 ${isSelected ? "bg-vtk-blue-soft/60" : ""}`}
                    >
                      <td className={td}>
                        {/* De link spant de hele rij: een klik op de rij opent de dag. */}
                        <Link
                          href={`${base}${path}?date=${ymd(s.date)}`}
                          className="font-medium text-vtk-ink after:absolute after:inset-0"
                          aria-current={isSelected ? "page" : undefined}
                        >
                          {shortDay(s.date)}
                        </Link>
                        {s.noShowsWaivedAt ? (
                          <span className="ml-2 rounded-full bg-vtk-blue-soft px-2 py-0.5 text-xs font-medium text-vtk-ink">
                            {nl ? "liep mis" : "went wrong"}
                          </span>
                        ) : null}
                      </td>
                      <td className={num}>{row.orders}</td>
                      <td className={num}>{row.pickedUp}</td>
                      <td className={num}>{row.reserved + row.noShows}</td>
                      <td className={num}>{formatEuro(row.pickedUpCents)}</td>
                      <td className={num}>{formatVouchers(row.vouchers, nl ? "nl" : "en")}</td>
                      <td className={num}>{formatEuro(row.pickedUpCents - row.voucherCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-zinc-300 font-semibold text-vtk-ink">
                  <td className={td}>{nl ? "Totaal" : "Total"}</td>
                  <td className={num}>{grand.orders}</td>
                  <td className={num}>{grand.pickedUp}</td>
                  <td className={num}>{grand.reserved + grand.noShows}</td>
                  <td className={num}>{formatEuro(grand.pickedUpCents)}</td>
                  <td className={num}>{formatVouchers(grand.vouchers, nl ? "nl" : "en")}</td>
                  <td className={num}>{formatEuro(grand.pickedUpCents - grand.voucherCents)}</td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </section>
      ) : null}
    </div>
  );
}

type OrderRow = {
  id: string;
  name: string;
  rNumber: string | null;
  items: string;
  total: string;
  extra: React.ReactNode;
};

/** Eén lijst van de gekozen dag: naam, wat, hoeveel, en eventueel een extra kolom. */
function OrderTable({
  title,
  empty,
  nl,
  rows,
  extraHeading,
  classes,
}: {
  title: string;
  empty: string;
  nl: boolean;
  rows: OrderRow[];
  extraHeading: string | null;
  classes: { th: string; td: string; num: string };
}) {
  const { th, td, num } = classes;
  return (
    <section className="space-y-2">
      <h2 className="flex items-baseline gap-2 text-lg font-semibold text-vtk-ink">
        {title}
        <span className="text-sm font-normal tabular-nums text-[#5c667f]">{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-[#5c667f]">{empty}</p>
      ) : (
        <Card className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-vtk-blue-soft text-left">
              <tr>
                <th className={th}>{nl ? "Naam" : "Name"}</th>
                <th className={th}>{nl ? "Bestelling" : "Order"}</th>
                <th className={`${th} !text-right`}>{nl ? "Bedrag" : "Amount"}</th>
                {extraHeading !== null ? <th className={th}>{extraHeading}</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-zinc-200">
                  <td className={td}>
                    <span className="block font-medium text-vtk-ink">{row.name}</span>
                    <span className="text-xs tabular-nums text-zinc-500">{row.rNumber ?? "–"}</span>
                  </td>
                  <td className={`${td} text-[#34405e]`}>{row.items}</td>
                  <td className={num}>{row.total}</td>
                  {extraHeading !== null ? <td className={td}>{row.extra}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}
