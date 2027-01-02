import { notFound } from "next/navigation";
import {
  Award,
  BookOpen,
  Building2,
  CalendarDays,
  Clock3,
  Coins,
  Flame,
  Hourglass,
  Lightbulb,
  Lock,
  MessageCircleHeart,
  Radio,
  Target,
  Timer,
  TrendingUp,
  UsersRound,
} from "lucide-react";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { brusselsDay } from "@/lib/app-usage-series";
import { SUBJECT_MIN_MEMBERS, type StudyStats } from "@/lib/study-stats";
import { studyStatsCache, warmAppAdmin } from "@/lib/appAdminCache";
import { getAllLeuvenConfig } from "@/lib/app-api/studyAllLeuven";
import { brusselsYMD, ymdKey } from "@/lib/brussels";
import { BLOKKEN_STATS_SINCE } from "@/lib/statsSince";
import { DailyChart } from "@/components/admin/DailyChart";
import { AdminMetric } from "@/components/ticketing/admin/AdminMetric";
import { formatNumber, formatPercent } from "@/components/ticketing/admin/format";
import { PeriodNav, SectionHead, periodFrom, periodStart } from "../StatsParts";
import { StudyDayChart } from "./StudyDayChart";
import { AllLeuvenForm } from "./AllLeuvenForm";

import "@/app/design/vtk-ticket-admin.css";

/**
 * Admin › Website › App › Blokken: hoe het studeren in de app gebruikt wordt. Hoeveel
 * leden tegelijk studeren (nu, per dag, per kwartier, per weekdag en uur), hoeveel er
 * gestudeerd wordt, hoe (timer, stopwatch, pomodoro, met of zonder slot), en wat er
 * rond gebeurt: groepen, berichten, muntjes en prestaties.
 *
 * Enkel totalen, nooit wie: zie `lib/study-stats.ts` en docs/app-gebruik.md.
 */
export default async function AdminAppBlokken({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ periode?: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  await requirePermission("home.edit");
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const t = (dutch: string, english: string) => (nl ? dutch : english);

  const period = periodFrom((await searchParams).periode);
  // Uit het geheugen wanneer iemand in de laatste minuten keek; `now` is dan het
  // moment van berekenen, zodat "studeert nu" en de periode bij de cijfers horen.
  const { value: stats, computedAt: now } = await studyStatsCache.get(period);
  warmAppAdmin("study", period, locale);
  const requestedFrom = periodStart(period, now);
  const allLeuven = await getAllLeuvenConfig();

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-zinc-500">
        {t(
          "Hoe Blokken gebruikt wordt: hoeveel leden tegelijk studeren, hoeveel en wanneer, op welke manier, en wat er rond het studeren gebeurt. Enkel totalen: wie hoeveel studeerde, staat nergens, net zoals er in de app geen VTK-brede ranglijst is.",
          "How Blokken is used: how many members study at once, how much and when, in which way, and what happens around studying. Totals only: who studied how much is shown nowhere, just as the app has no VTK-wide leaderboard.",
        )}
      </p>
      <AllLeuvenForm initial={allLeuven} today={ymdKey(brusselsYMD(new Date()))} locale={locale} />
      <PeriodNav period={period} href={`${base}/admin/app/blokken`} nl={nl} now={now} updatedAt={now} />
      {stats ? (
        <div className="ticket-admin space-y-5">{body(stats)}</div>
      ) : (
        <p className="ticket-admin-help">
          {t("Nog niemand heeft een studiesessie gestart.", "Nobody has started a study session yet.")}
        </p>
      )}
    </div>
  );

  function body(s: StudyStats) {
    const n = (value: number) => formatNumber(value, locale);
    const n1 = (value: number | null) => (value === null ? "–" : formatNumber(Math.round(value * 10) / 10, locale));
    const pct = (value: number | null) => (value === null ? "–" : formatPercent(value, locale));
    const ratio = (part: number, total: number) => (total > 0 ? part / total : null);
    const hours = (seconds: number | null) => {
      if (seconds === null) return "–";
      const minutes = Math.round(seconds / 60);
      if (minutes < 60) return `${minutes} min`;
      const h = Math.floor(minutes / 60);
      return minutes % 60 ? `${h} ${t("u", "h")} ${minutes % 60} min` : `${h} ${t("u", "h")}`;
    };
    const bigHours = (seconds: number) => `${n(Math.round(seconds / 3600))} ${t("uur", "hours")}`;
    const dayLabel = (day: string, long = false) =>
      new Date(`${day}T12:00:00Z`).toLocaleDateString(nl ? "nl-BE" : "en-GB", {
        weekday: long ? "long" : "short",
        day: "numeric",
        month: long ? "long" : "short",
        timeZone: "UTC",
      });
    const time = (at: number | null) =>
      at === null
        ? ""
        : new Date(at).toLocaleTimeString(nl ? "nl-BE" : "en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Brussels" });
    const weekdayName = (index: number, long = false) =>
      new Date(Date.UTC(2026, 0, 5 + index, 12)).toLocaleDateString(nl ? "nl-BE" : "en-GB", { weekday: long ? "long" : "short", timeZone: "UTC" });
    const weekly = s.unit === "week";
    const keyFormat = weekly ? "week" : "day";
    const perLabel = weekly ? t("per week", "per week") : t("per dag", "per day");
    const chartLabels = { table: t("Toon als tabel", "Show as table"), day: weekly ? t("Week", "Week") : t("Dag", "Day"), total: t("Totaal", "Total") };

    const lengthLabel: Record<string, string> = {
      lt15: t("korter dan 15 min", "under 15 min"),
      "15-30": "15 – 30 min",
      "30-60": "30 min – 1 u",
      "1-2": t("1 – 2 uur", "1 – 2 hours"),
      "2-4": t("2 – 4 uur", "2 – 4 hours"),
      "4plus": t("4 uur of meer", "4 hours or more"),
    };
    const dayBucketLabel: Record<string, string> = {
      "1": t("1 dag", "1 day"),
      "2-3": t("2 of 3 dagen", "2 or 3 days"),
      "4-7": t("4 tot 7 dagen", "4 to 7 days"),
      "8-14": t("8 tot 14 dagen", "8 to 14 days"),
      "15plus": t("15 dagen of meer", "15 days or more"),
    };
    const reasonLabel: Record<string, string> = {
      user: t("Zelf gestopt", "Stopped by the member"),
      timeout: t("Drie uur niets van de app gehoord", "No sign of the app for three hours"),
      cap: t("Afgekapt op het maximum (12 uur, tot 23 december 2026 8 uur)", "Capped at the maximum (12 hours, 8 until 23 December 2026)"),
      lock: t("Geknipt aan het slot, rest buiten de periode", "Split at the lock, rest outside the period"),
      open: t("Loopt nog", "Still running"),
      unknown: t("Onbekend", "Unknown"),
    };
    const modeLabel: Record<string, string> = {
      timer: "Timer",
      stopwatch: "Stopwatch",
      pomodoro: "Pomodoro",
    };
    const avatarLabel: Record<string, string> = {
      photo: t("Profielfoto", "Profile photo"),
      figuur: t("Eigen figuur", "Own figure"),
      tekening: t("Eigen tekening", "Own drawing"),
      bought: t("Gekochte avatar", "Bought avatar"),
    };

    const maxLength = Math.max(1, ...s.lengths.map((row) => row.sessions));
    const maxDays = Math.max(1, ...s.days.map((row) => row.members));
    const maxBuilding = Math.max(1, ...s.buildings.map((row) => row.builds));
    const maxSubject = Math.max(1, ...s.subjects.map((row) => row.seconds));
    const gridMax = Math.max(1, ...s.concurrency.grid.flatMap((row) => row.filter((value): value is number => value !== null)));

    // ---- Opvallend
    const insights: string[] = [];
    if (s.concurrency.peak) {
      insights.push(
        t(
          `Het drukste moment: ${n(s.concurrency.peak.value)} leden tegelijk, op ${dayLabel(s.concurrency.peak.day, true)} om ${time(s.concurrency.peak.at)}.`,
          `The busiest moment: ${n(s.concurrency.peak.value)} members at once, on ${dayLabel(s.concurrency.peak.day, true)} at ${time(s.concurrency.peak.at)}.`,
        ),
      );
    }
    let busiestCell: { weekday: number; hour: number; value: number } | null = null;
    s.concurrency.grid.forEach((row, weekday) =>
      row.forEach((value, hour) => {
        if (value !== null && (!busiestCell || value > busiestCell.value)) busiestCell = { weekday, hour, value };
      }),
    );
    const cell = busiestCell as { weekday: number; hour: number; value: number } | null;
    if (cell && cell.value >= 1) {
      insights.push(
        t(
          `De drukste vaste plek in de week: ${weekdayName(cell.weekday, true)} tussen ${cell.hour}u en ${cell.hour + 1}u, met gemiddeld ${n1(cell.value)} leden tegelijk.`,
          `The busiest regular slot in the week: ${weekdayName(cell.weekday, true)} between ${cell.hour}:00 and ${cell.hour + 1}:00, with ${n1(cell.value)} members at once on average.`,
        ),
      );
    }
    if (s.totals.studyShareOfApp !== null && s.totals.membersUsingApp >= 10) {
      insights.push(
        t(
          `${pct(s.totals.studyShareOfApp)} van de leden die de app in deze periode openden, startte minstens één keer een studiesessie (${n(s.totals.studiers)} van ${n(s.totals.membersUsingApp)}).`,
          `${pct(s.totals.studyShareOfApp)} of members who opened the app in this period started at least one study session (${n(s.totals.studiers)} of ${n(s.totals.membersUsingApp)}).`,
        ),
      );
    }
    if (s.goal.days >= 10) {
      insights.push(
        t(
          `Op ${pct(ratio(s.goal.met, s.goal.days))} van de dagen waarop iemand studeerde, haalde die zijn dagdoel.`,
          `On ${pct(ratio(s.goal.met, s.goal.days))} of the days someone studied, they reached their daily goal.`,
        ),
      );
    }
    const pomodoro = s.modes.find((row) => row.mode === "pomodoro");
    const buildTotal = s.modes.reduce((sum, row) => sum + row.builds, 0);
    if (buildTotal >= 10) {
      const top = s.modes[0]!;
      insights.push(
        t(
          `${modeLabel[top.mode] ?? top.mode} is de populairste manier: ${pct(ratio(top.builds, buildTotal))} van de gebouwen${pomodoro && top.mode !== "pomodoro" ? `, pomodoro ${pct(ratio(pomodoro.builds, buildTotal))}` : ""}.`,
          `${modeLabel[top.mode] ?? top.mode} is the most popular way: ${pct(ratio(top.builds, buildTotal))} of buildings${pomodoro && top.mode !== "pomodoro" ? `, pomodoro ${pct(ratio(pomodoro.builds, buildTotal))}` : ""}.`,
        ),
      );
    }
    if (s.ruins.builds >= 10) {
      insights.push(
        t(
          `${pct(ratio(s.ruins.builds - s.ruins.ruins - s.ruins.open, s.ruins.builds))} van de gebouwen raakte af; ${n(s.ruins.ruins)} werden een ruïne, waarvan ${n(s.ruins.cleared)} geruimd.`,
          `${pct(ratio(s.ruins.builds - s.ruins.ruins - s.ruins.open, s.ruins.builds))} of buildings got finished; ${n(s.ruins.ruins)} became a ruin, ${n(s.ruins.cleared)} of which were cleared.`,
        ),
      );
    }

    const measuredLater = requestedFrom === null || requestedFrom < BLOKKEN_STATS_SINCE;
    const totalSocial = s.social.cheers + s.social.nudges + s.social.pauses + s.social.flowers + s.social.drawings + s.social.letters;

    return (
      <>
        {measuredLater ? (
          <p className="ticket-admin-help">
            {t(
              `De cijfers tellen vanaf ${dayLabel(brusselsDay(BLOKKEN_STATS_SINCE), true)}, toen de app publiek werd. Wat testers ervoor studeerden, telt niet mee.`,
              `The figures count from ${dayLabel(brusselsDay(BLOKKEN_STATS_SINCE), true)}, when the app went public. What testers studied before that is left out.`,
            )}
          </p>
        ) : null}

        <div className="ticket-admin-metrics" aria-label={t("Nu en vandaag", "Now and today")}>
          <AdminMetric
            icon={Radio}
            label={t("Studeert nu", "Studying now")}
            value={n(s.now.studying)}
            detail={t(`${n(s.now.paused)} nemen nu pauze`, `${n(s.now.paused)} on a break now`)}
            tone={s.now.studying > 0 ? "success" : "default"}
          />
          <AdminMetric
            icon={Flame}
            label={t("Piek vandaag", "Peak today")}
            value={n(s.concurrency.todayPeak?.value ?? 0)}
            detail={
              s.concurrency.todayPeak?.at
                ? t(`tegelijk, om ${time(s.concurrency.todayPeak.at)}`, `at once, at ${time(s.concurrency.todayPeak.at)}`)
                : t("nog niemand vandaag", "nobody yet today")
            }
          />
          <AdminMetric
            icon={TrendingUp}
            label={t("Drukste moment", "Busiest moment")}
            value={n(s.concurrency.peak?.value ?? 0)}
            detail={
              s.concurrency.peak
                ? `${dayLabel(s.concurrency.peak.day)} ${time(s.concurrency.peak.at)}`
                : t("in deze periode", "in this period")
            }
          />
          <AdminMetric
            icon={UsersRound}
            label={t("Gemiddelde piek", "Average peak")}
            value={n1(s.concurrency.avgDailyPeak)}
            detail={t("per dag, op het drukste moment", "per day, at the busiest moment")}
          />
        </div>

        <div className="ticket-admin-metrics" aria-label={t("In deze periode", "In this period")}>
          <AdminMetric
            icon={Hourglass}
            label={t("Gestudeerd", "Studied")}
            value={bigHours(s.totals.seconds)}
            detail={`${n(s.totals.sessions)} ${t("studeerbeurten", "study sessions")}`}
          />
          <AdminMetric
            icon={UsersRound}
            label={t("Studeerden", "Studied")}
            value={n(s.totals.studiers)}
            detail={`${n(s.totals.newStudiers)} ${t("voor het eerst", "for the first time")} · ${n(s.totals.everStudied)} ${t("ooit", "ever")}`}
          />
          <AdminMetric
            icon={Clock3}
            label={t("Per lid", "Per member")}
            value={hours(s.totals.perStudier)}
            detail={t(`op gemiddeld ${n1(s.totals.avgDays)} dagen`, `on ${n1(s.totals.avgDays)} days on average`)}
          />
          <AdminMetric
            icon={Timer}
            label={t("Een studeerbeurt", "A study session")}
            value={hours(s.totals.medianSessionSeconds)}
            detail={`${t("mediaan · gem.", "median · avg.")} ${hours(s.totals.avgSessionSeconds)}`}
          />
        </div>

        {insights.length > 0 ? (
          <section className="ticket-admin-section space-y-4" aria-labelledby="study-insights">
            <SectionHead id="study-insights" icon={Lightbulb} title={t("Opvallend", "Worth noting")} />
            <ul className="grid gap-2 text-sm text-[#34405e]">
              {insights.map((insight) => (
                <li key={insight} className="border-l-2 border-vtk-yellow pl-3">
                  {insight}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-concurrent">
          <SectionHead
            id="study-concurrent"
            icon={UsersRound}
            title={t("Tegelijk aan het studeren", "Studying at once")}
            intro={t(
              "Hoeveel leden op hetzelfde moment een sessie hadden lopen, zonder wie op pauze stond. Per kwartier het hoogste aantal in dat kwartier. Wie twee toestellen gebruikt of zijn slot wisselt, telt één keer.",
              "How many members had a session running at the same moment, without those on a break. Per quarter hour the highest number in that quarter. Someone on two devices or switching their lock counts once.",
            )}
          />
          <StudyDayChart days={s.concurrency.days} today={brusselsDay(now)} locale={locale} />
          {s.concurrency.detailTrimmed ? (
            <p className="ticket-admin-help">
              {t(
                `Per kwartier enkel de laatste ${s.concurrency.days.length} dagen; de piek per dag hieronder gaat over de hele periode.`,
                `Per quarter hour only the last ${s.concurrency.days.length} days; the daily peak below covers the whole period.`,
              )}
            </p>
          ) : null}

          <div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t(`Piek ${perLabel}`, `Peak ${perLabel}`)}</h3>
              <DailyChart
                kind="lines"
                days={s.keys}
                keyFormat={keyFormat}
                series={[{ key: "peak", label: t("Hoogstens tegelijk", "Most at once"), color: "var(--chart-1)", values: s.series.peak }]}
                locale={locale}
                title={t("Hoogste aantal tegelijk", "Most at once")}
                labels={chartLabels}
              />
            </div>
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-semibold">{t("Per weekdag en uur, gemiddeld", "Per weekday and hour, on average")}</h3>
              <div className="ticket-admin-table-wrap">
                <table
                  className="ticket-admin-table min-w-[640px] text-xs"
                  style={{ tableLayout: "fixed" }}
                  data-compact
                  aria-label={t("Gemiddeld tegelijk per weekdag en uur", "Average at once per weekday and hour")}
                >
                  <colgroup>
                    <col style={{ width: 44 }} />
                    {Array.from({ length: 24 }, (_, hour) => (
                      <col key={hour} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{t("Dag", "Day")}</th>
                      {Array.from({ length: 24 }, (_, hour) => (
                        <th key={hour} className="!px-0 !text-center">
                          {hour}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.concurrency.grid.map((row, weekday) => (
                      <tr key={weekday}>
                        <th scope="row" className="!text-left">
                          {weekdayName(weekday)}
                        </th>
                        {row.map((value, hour) => (
                          <td
                            key={hour}
                            className="!px-0 !text-center tabular-nums"
                            title={value === null ? undefined : `${weekdayName(weekday)} ${hour}u: ${n1(value)}`}
                            style={
                              value === null || value === 0
                                ? undefined
                                : {
                                    background: `color-mix(in srgb, var(--chart-1) ${Math.round((value / gridMax) * 85)}%, var(--surface))`,
                                    color: value / gridMax > 0.55 ? "#fff" : undefined,
                                  }
                            }
                          >
                            {value === null || value === 0 ? "" : value >= 10 ? Math.round(value) : n1(value)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ticket-admin-help mt-2">
                {t(
                  "Elk vakje: het hoogste aantal tegelijk in dat uur, gemiddeld over de dagen met die weekdag in de periode.",
                  "Each cell: the highest number at once in that hour, averaged over the days with that weekday in the period.",
                )}
              </p>
            </div>
          </div>
        </section>

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-amount">
          <SectionHead
            id="study-amount"
            icon={Hourglass}
            title={t("Hoeveel er gestudeerd wordt", "How much is studied")}
            intro={t(
              "Zoals in de app hoort een sessie bij de dag waarop ze begon. Pauzes tellen niet mee.",
              "As in the app, a session belongs to the day it started. Breaks do not count.",
            )}
          />
          <div className="ticket-admin-grid" data-columns="2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t(`Uren ${perLabel}`, `Hours ${perLabel}`)}</h3>
              <DailyChart
                kind="bars"
                days={s.keys}
                keyFormat={keyFormat}
                series={[{ key: "hours", label: t("Uren", "Hours"), color: "var(--chart-1)", values: s.series.hours }]}
                locale={locale}
                title={t("Studie-uren", "Study hours")}
                labels={chartLabels}
              />
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t(`Leden ${perLabel}`, `Members ${perLabel}`)}</h3>
              <DailyChart
                kind="lines"
                days={s.keys}
                keyFormat={keyFormat}
                series={[
                  { key: "studiers", label: t("Studeerden", "Studied"), color: "var(--chart-1)", values: s.series.studiers },
                  { key: "new", label: t("Voor het eerst", "For the first time"), color: "var(--chart-2)", values: s.series.newStudiers },
                ]}
                locale={locale}
                title={t("Leden die studeerden", "Members who studied")}
                labels={chartLabels}
              />
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t("Leden die ooit studeerden, in totaal", "Members who ever studied, in total")}</h3>
            <DailyChart
              kind="lines"
              days={s.keys}
              keyFormat={keyFormat}
              series={[{ key: "total", label: t("Ooit gestudeerd", "Ever studied"), color: "var(--chart-3)", values: s.series.cumulativeStudiers }]}
              locale={locale}
              title={t("Leden die ooit studeerden", "Members who ever studied")}
              labels={chartLabels}
            />
          </div>
        </section>

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-habits">
          <SectionHead
            id="study-habits"
            icon={CalendarDays}
            title={t("Hoe lang en hoe vaak", "How long and how often")}
            intro={t(
              "Een studeerbeurt is één keer studeren: een sessie die geknipt werd omdat het slot wisselde, telt als één.",
              "A study session is studying once: a session that was split because the lock changed counts as one.",
            )}
          />
          <div className="ticket-admin-grid" data-columns="2">
            <div className="ticket-admin-table-wrap self-start">
              <table className="ticket-admin-table ticket-stats-table" data-compact>
                <thead>
                  <tr>
                    <th>{t("Lengte van een studeerbeurt", "Length of a session")}</th>
                    <th data-num>{t("Beurten", "Sessions")}</th>
                    <th data-num>{t("Aandeel", "Share")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.lengths.map((row) => (
                    <tr key={row.key}>
                      <td data-wrap="true">
                        <span className="ticket-stats-bar-label">
                          <strong>{lengthLabel[row.key]}</strong>
                          <span className="ticket-stats-bar" style={{ width: `${Math.round((row.sessions / maxLength) * 100)}%` }} aria-hidden="true" />
                        </span>
                      </td>
                      <td data-num>{n(row.sessions)}</td>
                      <td data-num>{pct(ratio(row.sessions, s.totals.sessions))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="ticket-admin-table-wrap self-start">
              <table className="ticket-admin-table ticket-stats-table" data-compact>
                <thead>
                  <tr>
                    <th>{t("Gestudeerd op", "Studied on")}</th>
                    <th data-num>{t("Leden", "Members")}</th>
                    <th data-num>{t("Aandeel", "Share")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.days.map((row) => (
                    <tr key={row.key}>
                      <td data-wrap="true">
                        <span className="ticket-stats-bar-label">
                          <strong>{dayBucketLabel[row.key]}</strong>
                          <span className="ticket-stats-bar" style={{ width: `${Math.round((row.members / maxDays) * 100)}%` }} aria-hidden="true" />
                        </span>
                      </td>
                      <td data-num>{n(row.members)}</td>
                      <td data-num>{pct(ratio(row.members, s.totals.studiers))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ticket-admin-metrics">
            <AdminMetric
              icon={Target}
              label={t("Dagdoel gehaald", "Daily goal reached")}
              value={pct(ratio(s.goal.met, s.goal.days))}
              detail={t(`op ${n(s.goal.met)} van ${n(s.goal.days)} studiedagen`, `on ${n(s.goal.met)} of ${n(s.goal.days)} study days`)}
            />
            <AdminMetric
              icon={Target}
              label={t("Standaard dagdoel", "Default daily goal")}
              value={pct(ratio(s.goal.standard, s.totals.studiers))}
              detail={t(`4 uur · ${n(s.goal.lower)} lager, ${n(s.goal.higher)} hoger`, `4 hours · ${n(s.goal.lower)} lower, ${n(s.goal.higher)} higher`)}
            />
            <AdminMetric
              icon={Target}
              label={t("Met een weekdoel", "With a weekly goal")}
              value={n(s.goal.withWeeklyGoal)}
              detail={t("van wie studeerde", "of those who studied")}
            />
            <AdminMetric
              icon={Lock}
              label={t("Apps op slot", "Apps locked")}
              value={pct(s.totals.lockedShare)}
              detail={t(`van de tijd · ${n(s.profiles.lockSetUp)} zetten ooit een slot`, `of the time · ${n(s.profiles.lockSetUp)} ever set one`)}
            />
          </div>

          <div className="ticket-admin-table-wrap">
            <table className="ticket-admin-table" data-compact>
              <thead>
                <tr>
                  <th>{t("Hoe een studeerbeurt eindigde", "How a session ended")}</th>
                  <th data-num>{t("Beurten", "Sessions")}</th>
                  <th data-num>{t("Aandeel", "Share")}</th>
                </tr>
              </thead>
              <tbody>
                {s.reasons.map((row) => (
                  <tr key={row.reason}>
                    <td>{reasonLabel[row.reason] ?? row.reason}</td>
                    <td data-num>{n(row.sessions)}</td>
                    <td data-num>{pct(ratio(row.sessions, s.totals.sessions))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-buildings">
          <SectionHead
            id="study-buildings"
            icon={Building2}
            title={t("Gebouwen en manier van studeren", "Buildings and way of studying")}
            intro={t(
              "Per gebouw dat in deze periode begon. Een gebouw onder de vijf minuten wordt niet bewaard; die tijd telt wel bij de uren hierboven.",
              "Per building started in this period. A building under five minutes is not kept; that time does count in the hours above.",
            )}
          />
          <div className="ticket-admin-table-wrap">
            <table className="ticket-admin-table" data-compact>
              <thead>
                <tr>
                  <th>{t("Manier", "Mode")}</th>
                  <th data-num>{t("Gebouwen", "Buildings")}</th>
                  <th data-num>{t("Aandeel", "Share")}</th>
                  <th data-num>{t("Afgewerkt", "Finished")}</th>
                  <th data-num>{t("Uren", "Hours")}</th>
                  <th data-num>{t("Gem. per gebouw", "Avg. per building")}</th>
                </tr>
              </thead>
              <tbody>
                {s.modes.map((row) => (
                  <tr key={row.mode}>
                    <td>{modeLabel[row.mode] ?? row.mode}</td>
                    <td data-num>{n(row.builds)}</td>
                    <td data-num>{pct(ratio(row.builds, buildTotal))}</td>
                    <td data-num>{pct(ratio(row.completed, row.builds))}</td>
                    <td data-num>{n(Math.round(row.seconds / 3600))}</td>
                    <td data-num>{hours(row.builds > 0 ? row.seconds / row.builds : null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="ticket-admin-grid" data-columns="2">
            <div className="ticket-admin-table-wrap self-start">
              <table className="ticket-admin-table ticket-stats-table" data-compact>
                <thead>
                  <tr>
                    <th>{t("Gebouw", "Building")}</th>
                    <th data-num>{t("Gestart", "Started")}</th>
                    <th data-num>{t("Afgewerkt", "Finished")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.buildings.slice(0, 15).map((row) => (
                    <tr key={row.building}>
                      <td data-wrap="true">
                        <span className="ticket-stats-bar-label">
                          <strong className="font-mono">{row.building}</strong>
                          <span className="ticket-stats-bar" style={{ width: `${Math.round((row.builds / maxBuilding) * 100)}%` }} aria-hidden="true" />
                        </span>
                      </td>
                      <td data-num>{n(row.builds)}</td>
                      <td data-num>{pct(ratio(row.completed, row.builds))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-4 self-start">
              <div className="ticket-admin-table-wrap">
                <table className="ticket-admin-table" data-compact>
                  <thead>
                    <tr>
                      <th>{t("Hoe een gebouw afliep", "How a building ended")}</th>
                      <th data-num>{t("Gebouwen", "Buildings")}</th>
                      <th data-num>{t("Aandeel", "Share")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        [t("Afgewerkt", "Finished"), s.ruins.builds - s.ruins.ruins - s.ruins.open],
                        [t("Ruïne, blijft staan", "Ruin, left standing"), s.ruins.ruins - s.ruins.cleared],
                        [t("Ruïne, geruimd", "Ruin, cleared"), s.ruins.cleared],
                        [t("Nog in de steigers", "Still being built"), s.ruins.open],
                      ] as const
                    ).map(([label, value]) => (
                      <tr key={label}>
                        <td>{label}</td>
                        <td data-num>{n(value)}</td>
                        <td data-num>{pct(ratio(value, s.ruins.builds))}</td>
                      </tr>
                    ))}
                    <tr>
                      <td>
                        <strong>{t("Totaal", "Total")}</strong>
                      </td>
                      <td data-num>
                        <strong>{n(s.ruins.builds)}</strong>
                      </td>
                      <td data-num />
                    </tr>
                  </tbody>
                </table>
              </div>
              {s.profiles.landmarks.length > 0 ? (
                <div className="ticket-admin-table-wrap">
                  <table className="ticket-admin-table" data-compact>
                    <thead>
                      <tr>
                        <th>{t("Groot bouwwerk als doel, nu", "Landmark as goal, now")}</th>
                        <th data-num>{t("Leden", "Members")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.profiles.landmarks.map(([landmark, members]) => (
                        <tr key={landmark}>
                          <td className="font-mono">{landmark}</td>
                          <td data-num>{n(members)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-subjects">
          <SectionHead
            id="study-subjects"
            icon={BookOpen}
            title={t("Vakken", "Subjects")}
            intro={t(
              `Waaraan gewerkt werd, zoals de leden het vak zelf noemden. Een vak staat er pas wanneer minstens ${SUBJECT_MIN_MEMBERS} leden het zo noemden, en nooit wanneer het verborgen was.`,
              `What people worked on, as members named the subject themselves. A subject only appears once at least ${SUBJECT_MIN_MEMBERS} members named it that way, and never when it was hidden.`,
            )}
          />
          {s.subjects.length === 0 ? (
            <p className="ticket-admin-help">{t("Nog geen vak dat genoeg leden noemden.", "No subject named by enough members yet.")}</p>
          ) : (
            <div className="ticket-admin-table-wrap">
              <table className="ticket-admin-table ticket-stats-table" data-compact>
                <thead>
                  <tr>
                    <th>{t("Vak", "Subject")}</th>
                    <th data-num>{t("Leden", "Members")}</th>
                    <th data-num>{t("Uren", "Hours")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.subjects.map((row) => (
                    <tr key={row.subject}>
                      <td data-wrap="true">
                        <span className="ticket-stats-bar-label">
                          <strong>{row.subject}</strong>
                          <span className="ticket-stats-bar" style={{ width: `${Math.round((row.seconds / maxSubject) * 100)}%` }} aria-hidden="true" />
                        </span>
                      </td>
                      <td data-num>{n(row.members)}</td>
                      <td data-num>{n(Math.round(row.seconds / 3600))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="ticket-admin-help mt-2">
            {t(
              `${pct(s.subjectInfo.withSubject)} van de studietijd had een zichtbaar vak; ${n(s.subjectInfo.hiddenSessions)} sessies verborgen het.`,
              `${pct(s.subjectInfo.withSubject)} of study time had a visible subject; ${n(s.subjectInfo.hiddenSessions)} sessions hid it.`,
            )}
          </p>
        </section>

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-together">
          <SectionHead
            id="study-together"
            icon={MessageCircleHeart}
            title={t("Samen blokken", "Studying together")}
            intro={t(
              "Blokgroepen en wat groepsgenoten elkaar sturen. De praesidiumgroep staat niet in de databank en telt hier niet als groep.",
              "Study groups and what group members send each other. The praesidium group is not in the database and does not count as a group here.",
            )}
          />
          <div className="ticket-admin-metrics">
            <AdminMetric
              icon={UsersRound}
              label={t("Blokgroepen", "Study groups")}
              value={n(s.groups.groups)}
              detail={t(`${n(s.groups.realGroups)} met 2+ leden · ${n(s.groups.newGroups)} nieuw`, `${n(s.groups.realGroups)} with 2+ members · ${n(s.groups.newGroups)} new`)}
            />
            <AdminMetric
              icon={UsersRound}
              label={t("Grootte van een groep", "Group size")}
              value={n1(s.groups.medianSize)}
              detail={t(`mediaan · grootste ${n(s.groups.largest)}`, `median · largest ${n(s.groups.largest)}`)}
            />
            <AdminMetric
              icon={Target}
              label={t("Met een groepsdoel", "With a group goal")}
              value={n(s.groups.withGoal)}
              detail={t(`van de ${n(s.groups.groups)} groepen`, `of the ${n(s.groups.groups)} groups`)}
            />
            <AdminMetric
              icon={UsersRound}
              label={t("Studeerders in een groep", "Studiers in a group")}
              value={pct(ratio(s.totals.inGroup, s.totals.studiers))}
              detail={t(`van wie studeerde · ${n(s.groups.inGroup)} in totaal`, `of those who studied · ${n(s.groups.inGroup)} in total`)}
            />
          </div>
          <div className="ticket-admin-table-wrap">
            <table className="ticket-admin-table" data-compact>
              <thead>
                <tr>
                  <th>{t("Bericht of bezoek", "Message or visit")}</th>
                  <th data-num>{t("Aantal", "Count")}</th>
                  <th>{t("Toelichting", "Note")}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{t("Aanmoedigingen", "Cheers")}</td>
                  <td data-num>{n(s.social.cheers)}</td>
                  <td data-wrap="true">{t("één per dag per persoon", "one per day per person")}</td>
                </tr>
                <tr>
                  <td>{t('"Zou jij niet moeten studeren?"', '"Shouldn\'t you be studying?"')}</td>
                  <td data-num>{n(s.social.nudges)}</td>
                  <td data-wrap="true">{t("één per dag per persoon", "one per day per person")}</td>
                </tr>
                <tr>
                  <td>{t("Vragen om pauze", "Break requests")}</td>
                  <td data-num>{n(s.social.pauses)}</td>
                  <td data-wrap="true">
                    {t(
                      `${n(s.social.pausesAnswered)} kregen een "Ik kom eraan!", ${n(s.social.pauseReplies)} keer in totaal`,
                      `${n(s.social.pausesAnswered)} got an "I'm coming!", ${n(s.social.pauseReplies)} times in total`,
                    )}
                  </td>
                </tr>
                <tr>
                  <td>{t("Bloemen op een eiland", "Flowers on an island")}</td>
                  <td data-num>{n(s.social.flowers)}</td>
                  <td data-wrap="true">{t("één bezoek per dag per persoon", "one visit per day per person")}</td>
                </tr>
                <tr>
                  <td>{t("Tekeningen op een muur", "Drawings on a wall")}</td>
                  <td data-num>{n(s.social.drawings)}</td>
                  <td data-wrap="true" />
                </tr>
                <tr>
                  <td>{t("Briefjes aan de deur", "Notes on the door")}</td>
                  <td data-num>{n(s.social.letters)}</td>
                  <td data-wrap="true" />
                </tr>
                <tr>
                  <td>{t("Wandelaars aangetikt", "Walkers tapped")}</td>
                  <td data-num>{n(s.social.visitorFinds)}</td>
                  <td data-wrap="true">{t(`door ${n(s.social.visitorFinders)} leden`, `by ${n(s.social.visitorFinders)} members`)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="ticket-admin-help mt-2">
            {t(
              `${n(totalSocial)} berichten en bezoeken; ${n(s.social.nudgeSenders)} leden stuurden een bericht, ${n(s.social.noteSenders)} gingen op bezoek. ${n(s.groups.joins)} keer stapte iemand in een groep.`,
              `${n(totalSocial)} messages and visits; ${n(s.social.nudgeSenders)} members sent a message, ${n(s.social.noteSenders)} paid a visit. Someone joined a group ${n(s.groups.joins)} times.`,
            )}
          </p>
        </section>

        <section className="ticket-admin-section space-y-4" aria-labelledby="study-coins">
          <SectionHead
            id="study-coins"
            icon={Coins}
            title={t("Bakstenen en winkel", "Bricks and shop")}
            intro={t(
              "Verdiend met studeren en met de wandelaars op het eiland; uitgegeven aan avatars, thema's, stukken voor de figuur en vrije dagen.",
              "Earned by studying and from walkers on the island; spent on avatars, themes, pieces for the figure and free days.",
            )}
          />
          <div className="ticket-admin-metrics">
            <AdminMetric
              icon={Coins}
              label={t("Verdiend", "Earned")}
              value={n(s.economy.earnedBuilds + s.economy.earnedVisitors)}
              detail={t(`${n(s.economy.earnedVisitors)} daarvan van wandelaars`, `${n(s.economy.earnedVisitors)} of them from walkers`)}
            />
            <AdminMetric
              icon={Coins}
              label={t("Uitgegeven", "Spent")}
              value={n(s.economy.spentItems + s.economy.spentFreeDays)}
              detail={t(`${n(s.economy.boughtItems)} aankopen · ${n(s.economy.freeDays)} vrije dagen`, `${n(s.economy.boughtItems)} purchases · ${n(s.economy.freeDays)} free days`)}
            />
            <AdminMetric
              icon={UsersRound}
              label={t("Kochten iets", "Bought something")}
              value={n(s.economy.buyers)}
              detail={t("leden, in deze periode", "members, in this period")}
            />
            <AdminMetric
              icon={Coins}
              label={t("Op de rekening, nu", "In accounts, now")}
              value={n(s.economy.balance)}
              detail={t(`over ${n(s.profiles.total)} profielen`, `across ${n(s.profiles.total)} profiles`)}
            />
          </div>
          <div className="ticket-admin-grid" data-columns="2">
            <div className="ticket-admin-table-wrap self-start">
              <table className="ticket-admin-table" data-compact>
                <thead>
                  <tr>
                    <th>{t("Meest gekocht", "Most bought")}</th>
                    <th data-num>{t("Keer", "Times")}</th>
                    <th data-num>{t("Bakstenen", "Bricks")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.economy.items.length === 0 ? (
                    <tr>
                      <td colSpan={3}>{t("Nog niets gekocht in deze periode.", "Nothing bought in this period yet.")}</td>
                    </tr>
                  ) : (
                    s.economy.items.map((row) => (
                      <tr key={row.item}>
                        <td className="font-mono">{row.item}</td>
                        <td data-num>{n(row.count)}</td>
                        <td data-num>{n(row.coins)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="grid gap-4 self-start">
              <div className="ticket-admin-table-wrap">
                <table className="ticket-admin-table" data-compact>
                  <thead>
                    <tr>
                      <th>{t("Avatar in een groep, nu", "Avatar in a group, now")}</th>
                      <th data-num>{t("Leden", "Members")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.profiles.avatars.map(([kind, members]) => (
                      <tr key={kind}>
                        <td>{avatarLabel[kind] ?? kind}</td>
                        <td data-num>{n(members)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {s.profiles.themes.length > 0 ? (
                <div className="ticket-admin-table-wrap">
                  <table className="ticket-admin-table" data-compact>
                    <thead>
                      <tr>
                        <th>{t("Thema van het eiland, nu", "Island theme, now")}</th>
                        <th data-num>{t("Leden", "Members")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.profiles.themes.map(([theme, members]) => (
                        <tr key={theme}>
                          <td className="font-mono">{theme}</td>
                          <td data-num>{n(members)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {s.achievements.length > 0 ? (
          <section className="ticket-admin-section space-y-4" aria-labelledby="study-achievements">
            <SectionHead id="study-achievements" icon={Award} title={t("Prestaties", "Achievements")} />
            <div className="ticket-admin-table-wrap">
              <table className="ticket-admin-table" data-compact>
                <thead>
                  <tr>
                    <th>{t("Prestatie", "Achievement")}</th>
                    <th data-num>{t("In deze periode", "In this period")}</th>
                    <th data-num>{t("Ooit", "Ever")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.achievements.map((row) => (
                    <tr key={row.key}>
                      <td className="font-mono">{row.key}</td>
                      <td data-num>{n(row.inPeriod)}</td>
                      <td data-num>{n(row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </>
    );
  }
}
