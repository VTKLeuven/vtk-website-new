"use client";

import { useMemo, useState } from "react";
import { DailyChart } from "@/components/admin/DailyChart";
import { ThemedSelect } from "@/components/ui/ThemedSelect";

export type StudyDay = { day: string; quarters: number[]; peak: number; peakAt: number | null };

type Selection = "average" | "busiest" | "today" | "yesterday" | `day:${string}`;
type Filter = "all" | "weekdays" | "weekend";

const QUARTERS = Array.from({ length: 96 }, (_, index) => {
  const minutes = index * 15;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

/** 1 = maandag ... 7 = zondag, van een `yyyy-mm-dd`. */
function isoWeekday(day: string): number {
  return ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

/**
 * Hoeveel leden tegelijk studeerden, per kwartier van één dag, naast een gemiddelde
 * dag in de periode. Kiezen gebeurt in de browser: alle dagen van de periode komen
 * mee van de server (`lib/study-stats.ts`), zo'n 96 getallen per dag.
 *
 * Een kwartier toont het hoogste aantal in dat kwartier; het gemiddelde is het
 * gemiddelde daarvan over de dagen die de filter doorlaat.
 */
export function StudyDayChart({
  days,
  today,
  locale,
}: {
  days: StudyDay[];
  today: string;
  locale: "nl" | "en";
}) {
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const [selection, setSelection] = useState<Selection>(days.some((day) => day.day === today) ? "today" : "average");
  const [filter, setFilter] = useState<Filter>("all");

  const yesterday = days.length >= 2 ? days[days.length - 2]!.day : null;
  const busiest = useMemo(
    () => days.reduce<StudyDay | null>((best, day) => (!best || day.peak > best.peak ? day : best), null),
    [days],
  );

  const filtered = useMemo(
    () =>
      days.filter((day) => {
        // Vandaag is nog niet voorbij: die trekt het gemiddelde van de avond omlaag.
        if (day.day === today) return false;
        const weekday = isoWeekday(day.day);
        if (filter === "weekdays") return weekday <= 5;
        if (filter === "weekend") return weekday >= 6;
        return true;
      }),
    [days, filter, today],
  );
  const average = useMemo(
    () =>
      QUARTERS.map((_, index) =>
        filtered.length === 0
          ? null
          : Math.round((filtered.reduce((sum, day) => sum + (day.quarters[index] ?? 0), 0) / filtered.length) * 10) / 10,
      ),
    [filtered],
  );

  const chosen: StudyDay | null =
    selection === "average"
      ? null
      : selection === "busiest"
        ? busiest
        : selection === "today"
          ? (days.find((day) => day.day === today) ?? null)
          : selection === "yesterday"
            ? (days.find((day) => day.day === yesterday) ?? null)
            : (days.find((day) => day.day === selection.slice(4)) ?? null);

  const dayName = (day: string, long = false) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString(nl ? "nl-BE" : "en-GB", {
      weekday: long ? "long" : "short",
      day: "numeric",
      month: long ? "long" : "short",
      timeZone: "UTC",
    });
  const time = (at: number) =>
    new Date(at).toLocaleTimeString(nl ? "nl-BE" : "en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Brussels" });
  const filterLabel = filter === "weekdays" ? t("weekdagen", "weekdays") : filter === "weekend" ? t("weekend", "weekend") : t("alle dagen", "all days");

  const averageSeries = {
    key: "average",
    label: t(`Gemiddeld (${filterLabel})`, `Average (${filterLabel})`),
    color: "var(--chart-3)",
    values: average,
  };
  const series = chosen
    ? [{ key: "day", label: dayName(chosen.day), color: "var(--chart-1)", values: chosen.quarters }, averageSeries]
    : [averageSeries];

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${
      active ? "border-vtk-ink bg-vtk-ink text-vtk-surface" : "border-vtk-blue/15 text-vtk-ink hover:bg-vtk-blue-soft/60"
    }`;

  const dayOptions = [...days].reverse().map((day) => ({
    value: `day:${day.day}`,
    label: `${dayName(day.day)}: ${t("piek", "peak")} ${day.peak}`,
  }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Welke dag", "Which day")}>
        {(
          [
            ["today", t("Vandaag", "Today")],
            ["yesterday", t("Gisteren", "Yesterday")],
            ["busiest", t("Drukste dag", "Busiest day")],
            ["average", t("Enkel het gemiddelde", "Average only")],
          ] as const
        )
          // Vandaag en gisteren enkel wanneer ze in de periode vallen.
          .filter(([key]) => (key === "today" ? days.some((day) => day.day === today) : key === "yesterday" ? yesterday !== null : true))
          .map(([key, label]) => (
            <button key={key} type="button" className={chip(selection === key)} aria-pressed={selection === key} onClick={() => setSelection(key)}>
              {label}
            </button>
          ))}
        <div className="w-56">
          <ThemedSelect
            name="study-day"
            ariaLabel={t("Kies een dag", "Pick a day")}
            options={[{ value: "", label: t("Kies een dag…", "Pick a day…") }, ...dayOptions]}
            value={selection.startsWith("day:") ? selection : ""}
            onChange={(value) => setSelection(value ? (value as Selection) : "average")}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Gemiddelde over", "Average over")}>
        <span className="text-sm text-[#5c667f]">{t("Gemiddelde over", "Average over")}</span>
        {(
          [
            ["all", t("Alle dagen", "All days")],
            ["weekdays", t("Weekdagen", "Weekdays")],
            ["weekend", t("Weekend", "Weekend")],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" className={chip(filter === key)} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>

      <p className="text-sm text-[#34405e]" aria-live="polite">
        {chosen
          ? chosen.peak > 0 && chosen.peakAt !== null
            ? t(
                `${dayName(chosen.day, true)}: hoogstens ${chosen.peak} tegelijk, voor het eerst om ${time(chosen.peakAt)}.`,
                `${dayName(chosen.day, true)}: at most ${chosen.peak} at once, first at ${time(chosen.peakAt)}.`,
              )
            : t(`${dayName(chosen.day, true)}: niemand studeerde.`, `${dayName(chosen.day, true)}: nobody studied.`)
          : t(
              `Gemiddeld over ${filtered.length} ${filtered.length === 1 ? "dag" : "dagen"} (${filterLabel}, zonder vandaag).`,
              `Averaged over ${filtered.length} ${filtered.length === 1 ? "day" : "days"} (${filterLabel}, without today).`,
            )}
      </p>

      <DailyChart
        kind="lines"
        days={QUARTERS}
        keyFormat="time"
        series={series}
        locale={locale}
        title={t("Tegelijk aan het studeren, per kwartier", "Studying at once, per quarter hour")}
        labels={{ table: t("Toon als tabel", "Show as table"), day: t("Kwartier", "Quarter"), total: t("Totaal", "Total") }}
      />
    </div>
  );
}
