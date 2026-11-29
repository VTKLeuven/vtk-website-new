"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RENTAL_STATUS_META, isDeclinedRental } from "@/lib/theokotVerhuur";
import { RentalCalendarSubscribe } from "@/components/theokot/RentalCalendarSubscribe";
import { RentalMonthGrid } from "@/components/theokot/RentalMonthGrid";
import {
  addDays,
  buildRentalTimeSegments,
  dayKey,
  dayPartLabel,
  groupByDay,
  mondayOf,
  weekdayLabels,
  type DayPart,
} from "@/components/theokot/rentalGrid";
import { layoutDayEvents } from "@/lib/calendarLayout";
import type { RentalView } from "./types";

/**
 * De verhuurkalender: maand, week en dag.
 *
 * Waar deze kalender voor bestaat: zien of de zaal die dag al bezet is. Daarom
 * staat een goedgekeurde verhuur er vol op en een aanvraag die nog wacht dof met
 * een streepjesrand. Dat onderscheid zit in de CSS (`.tv-chip[data-status]`),
 * niet in de kleur alleen, zodat het ook leesbaar is voor wie kleuren moeilijk
 * uit elkaar houdt.
 *
 * Wat geweigerd of geannuleerd is, staat er standaard **niet** op: die zeggen
 * niets over of de zaal vrij is. Een vinkje zet ze terug, doorstreept, voor wie
 * wil nagaan of er al eens geweigerd werd.
 *
 * Alle aanvragen van het werkingsjaar zitten al in `rentals`, dus bladeren
 * tussen maanden haalt niets op. De datumrekenkunde gebeurt op jaar/maand/dag en
 * niet op instants: `rental.day` en `rental.minutes` staan er al in
 * Brussel-wandklok in (zie `types.ts`).
 */

const VIEWS = ["month", "week", "day"] as const;
type View = (typeof VIEWS)[number];

/** Het volledige etmaal: een verhuur begint 's avonds en eindigt na middernacht. */
const HOURS = Array.from({ length: 25 }, (_, i) => i);
const HOUR_PX = 46;
/** Waar het raster op opent; eerder op de dag staat de zaal toch leeg. */
const SCROLL_TO_HOUR = 16;

const VIEW_LABELS: Record<View, { nl: string; en: string }> = {
  month: { nl: "Maand", en: "Month" },
  week: { nl: "Week", en: "Week" },
  day: { nl: "Dag", en: "Day" },
};

/** De kleur van een blokje volgt zijn toon; de status zelf staat in de CSS. */
const TONE_COLOUR: Record<string, string> = {
  waiting: "#B45309",
  ok: "#0E9F6E",
  no: "#BE123C",
  done: "#5C667F",
};

/* De rekenkunde van de rasters (dagsleutels, het maandraster, het opsplitsen van
   een verhuur die na middernacht doorloopt) staat in
   `components/theokot/rentalGrid.ts`, omdat de publieke beschikbaarheidskalender
   op /theokot/verhuur dezelfde verhuren tekent. */

export function RentalCalendar({
  nl,
  rentals,
  selectedId,
  onSelect,
  feedBaseUrl,
}: {
  nl: boolean;
  rentals: RentalView[];
  selectedId: string | null;
  onSelect: (rental: RentalView) => void;
  feedBaseUrl?: string;
}) {
  const [view, setView] = useState<View>("month");
  const [showDeclined, setShowDeclined] = useState(false);
  const [cursor, setCursor] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const bodyRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(
    () => (showDeclined ? rentals : rentals.filter((rental) => !isDeclinedRental(rental.status))),
    [rentals, showDeclined],
  );
  const declinedCount = rentals.filter((rental) => isDeclinedRental(rental.status)).length;

  const byDay = useMemo(() => groupByDay(visible), [visible]);

  const timeSegmentsByDay = useMemo(() => buildRentalTimeSegments(visible), [visible]);

  // Bij het openen van week of dag meteen naar de avond scrollen; anders staat
  // het raster op middernacht en lijkt de dag leeg.
  useEffect(() => {
    if (view === "month") return;
    const body = bodyRef.current;
    if (body) body.scrollTop = Math.max(0, SCROLL_TO_HOUR * HOUR_PX - 8);
  }, [view]);

  const step = (direction: 1 | -1) => {
    if (view === "month") {
      setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + direction, 1));
    } else {
      setCursor((prev) => addDays(prev, direction * (view === "week" ? 7 : 1)));
    }
  };

  const monthFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    month: "long",
    year: "numeric",
  });
  const dayFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const today = dayKey(new Date());
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(today);
  const dates =
    view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(cursor), i)) : [cursor];
  const dows = weekdayLabels(nl);

  const formatSelectedDate = (key: string, isNl: boolean): string => {
    const [y, m, d] = key.split("-").map(Number);
    const date = new Date(y!, m! - 1, d!);
    const fmt = new Intl.DateTimeFormat(isNl ? "nl-BE" : "en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    const text = fmt.format(date);
    return text.charAt(0).toUpperCase() + text.slice(1);
  };

  return (
    <div>
      <div className="tv-toolbar">
        <button
          type="button"
          className="tv-step"
          onClick={() => step(-1)}
          aria-label={nl ? "Vorige" : "Previous"}
        >
          ‹
        </button>
        <button
          type="button"
          className="tv-step"
          onClick={() => step(1)}
          aria-label={nl ? "Volgende" : "Next"}
        >
          ›
        </button>
        <span className="tv-toolbar-title">
          {view === "day" ? dayFmt.format(cursor) : monthFmt.format(cursor)}
        </span>
        <button
          type="button"
          className="rounded-full border border-vtk-blue/15 px-3 py-1 text-xs font-semibold text-vtk-ink hover:bg-vtk-blue-soft/60"
          onClick={() => {
            const now = new Date();
            setCursor(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
          }}
        >
          {nl ? "Vandaag" : "Today"}
        </button>

        {feedBaseUrl && (
          <RentalCalendarSubscribe
            compact
            feedBaseUrl={feedBaseUrl}
            locale={nl ? "nl" : "en"}
          />
        )}

        <div className="tv-spacer tv-segment" role="group" aria-label={nl ? "Weergave" : "View"}>
          {VIEWS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
            >
              {VIEW_LABELS[value][nl ? "nl" : "en"]}
            </button>
          ))}
        </div>
      </div>

      <p className="tv-legend">
        <span>
          <i style={{ background: TONE_COLOUR.ok }} />
          {nl ? "Goedgekeurd: de zaal is bezet" : "Approved: the room is taken"}
        </span>
        <span>
          <i
            style={{
              background: "transparent",
              border: `1px dashed ${TONE_COLOUR.waiting}`,
            }}
          />
          {nl ? "Aangevraagd, nog niet beslist" : "Requested, not decided yet"}
        </span>
        {/* De legende beschrijft wat er staat, dus de derde toestand hoort bij
            het vinkje dat haar aan- en uitzet in plaats van er los boven. */}
        <label className="tv-legend-toggle">
          <input
            type="checkbox"
            checked={showDeclined}
            onChange={(event) => setShowDeclined(event.target.checked)}
          />
          <i style={{ background: TONE_COLOUR.no, opacity: 0.5 }} />
          {nl ? "Geweigerd of geannuleerd tonen" : "Show denied or cancelled"}
          {declinedCount > 0 ? ` (${declinedCount})` : ""}
        </label>
      </p>

      {view === "month" ? (
        <>
          <RentalMonthGrid
            nl={nl}
            cursor={cursor}
            todayKey={today}
            selectedKey={selectedDayKey}
            onSelectDate={setSelectedDayKey}
            cellAriaLabel={(cell) => {
              const rentalsOnDay = byDay.get(cell.key) ?? [];
              return `${cell.key}, ${rentalsOnDay.length} ${
                rentalsOnDay.length === 1
                  ? nl ? "aanvraag" : "request"
                  : nl ? "aanvragen" : "requests"
              }`;
            }}
            renderCell={(cell) => {
              const rentalsOnDay = byDay.get(cell.key) ?? [];
              return (
                <>
                  <div className="tv-month-chips">
                    {rentalsOnDay.map(({ item: rental, part }) => (
                      <Chip
                        key={rental.id}
                        nl={nl}
                        rental={rental}
                        part={part}
                        selected={rental.id === selectedId}
                        onSelect={onSelect}
                      />
                    ))}
                  </div>
                  {rentalsOnDay.length > 0 && (
                    <span className="tv-dots" aria-hidden="true">
                      {rentalsOnDay.slice(0, 3).map(({ item: r }) => {
                        const meta = RENTAL_STATUS_META[r.status];
                        return (
                          <i
                            key={r.id}
                            className="tv-dot"
                            style={{ background: TONE_COLOUR[meta.tone] ?? TONE_COLOUR.waiting }}
                          />
                        );
                      })}
                    </span>
                  )}
                </>
              );
            }}
          />

          {selectedDayKey && (
            <div className="tv-admin-day-detail">
              <h4>{formatSelectedDate(selectedDayKey, nl)}</h4>
              {(byDay.get(selectedDayKey) ?? []).length === 0 ? (
                <p className="tv-avail-note">
                  {nl ? "Geen verhuren op deze dag." : "No rentals on this day."}
                </p>
              ) : (
                <div className="tv-admin-day-chips">
                  {(byDay.get(selectedDayKey) ?? []).map(({ item: rental, part }) => (
                    <Chip
                      key={rental.id}
                      nl={nl}
                      rental={rental}
                      part={part}
                      selected={rental.id === selectedId}
                      onSelect={onSelect}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="tv-time">
          <div
            className="tv-time-head"
            style={{ gridTemplateColumns: `48px repeat(${dates.length}, minmax(0, 1fr))` }}
          >
            <div />
            {dates.map((date) => (
              <div key={dayKey(date)} data-today={dayKey(date) === today}>
                <div className="tv-dow">{dows[(date.getDay() + 6) % 7]}</div>
                <div className="tv-dom">{date.getDate()}</div>
              </div>
            ))}
          </div>
          <div
            className="tv-time-body"
            ref={bodyRef}
            style={{ gridTemplateColumns: `48px repeat(${dates.length}, minmax(0, 1fr))` }}
          >
            <div className="tv-hours">
              {HOURS.map((hour) => (
                <div key={hour}>{`${String(hour % 24).padStart(2, "0")}:00`}</div>
              ))}
            </div>
            {dates.map((date) => {
              const key = dayKey(date);
              const daySegments = timeSegmentsByDay.get(key) ?? [];
              const layout = layoutDayEvents(
                daySegments,
                Math.ceil((26 / HOUR_PX) * 60),
              );
              return (
                <div key={key} className="tv-col" style={{ height: HOURS.length * HOUR_PX }}>
                  {HOURS.map((hour, index) => (
                    <div key={hour} className="tv-hourline" style={{ top: index * HOUR_PX }} />
                  ))}
                  {layout.map((segment) => {
                    const rental = segment.item;
                    const widthPct = 100 / segment.lanes;
                    const leftPct = segment.lane * widthPct;
                    return (
                      <div
                        key={segment.key}
                        className="tv-event"
                        style={{
                          top: (segment.minutes / 60) * HOUR_PX,
                          height: Math.max(26, ((segment.endMinutes - segment.minutes) / 60) * HOUR_PX),
                          left: `calc(${leftPct}% + 2px)`,
                          width: `calc(${widthPct}% - 4px)`,
                          right: "auto",
                          zIndex: rental.id === selectedId ? 3 : 1,
                        }}
                      >
                        <Chip
                          nl={nl}
                          rental={rental}
                          selected={rental.id === selectedId}
                          onSelect={onSelect}
                          part={segment.part}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Eén verhuur als klikbaar blokje. Op een dag van een verhuur over meerdere
 * dagen, of op de ochtend na een avond, toont het enkel dat deel ("hele dag",
 * "tot 02:00"); de volledige periode staat in de tooltip en het paneel.
 */
function Chip({
  nl,
  rental,
  selected,
  onSelect,
  part = "whole",
}: {
  nl: boolean;
  rental: RentalView;
  selected: boolean;
  onSelect: (rental: RentalView) => void;
  part?: DayPart;
}) {
  const meta = RENTAL_STATUS_META[rental.status];
  const timeText = dayPartLabel(part, rental, nl) ?? rental.timeLabel;
  return (
    <button
      type="button"
      className="tv-chip"
      data-status={rental.status}
      aria-current={selected}
      style={{ ["--tone" as string]: TONE_COLOUR[meta.tone] }}
      onClick={() => onSelect(rental)}
      title={`${rental.timeLabel} · ${rental.responsibleName} — ${rental.purpose} (${meta[nl ? "nl" : "en"]})`}
    >
      <span>
        <strong>{timeText}</strong>
        {rental.responsibleName}
      </span>
      <span className="opacity-70">{rental.purpose}</span>
    </button>
  );
}
