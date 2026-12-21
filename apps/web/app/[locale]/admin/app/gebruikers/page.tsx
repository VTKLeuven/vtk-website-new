import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { BellOff, CircleHelp, Smartphone, UserRoundX, UsersRound } from "lucide-react";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { currentStudyYear, currentWorkingYear, formatWorkingYear } from "@/lib/workingYear";
import {
  appUserTotals,
  filterAppUsers,
  formatStudySeconds,
  isEveryAccount,
  parsePopulation,
  parseSort,
  parseStatus,
  type AppUserPopulation,
  type AppUserSort,
  type AppUserStatus,
} from "@/lib/app-users";
import { appUsersCache, warmAppAdmin } from "@/lib/appAdminCache";
import { LinkedRow } from "@/components/ui/LinkedRow";
import { AdminMetric } from "@/components/ticketing/admin/AdminMetric";
import { formatNumber, formatPercent } from "@/components/ticketing/admin/format";
import { MemberSearch } from "../../(leden)/leden/MemberSearch";

/**
 * Admin › Website › App › Wie heeft de app: per persoon of die de app heeft,
 * op welk toestel en wanneer laatst geopend, en hoeveel uur die al heeft
 * gestudeerd via de app. Voor het praesidium (standaard: wie moet ze zeker
 * hebben), de leden van dit academiejaar, elk account met de app, of wie de app
 * heeft maar volgens KU Leuven niet aan de faculteit studeert. De
 * statistieken zelf blijven totalen; behalve studietijd staat er niets van wat
 * iemand in de app deed hier. Zie `lib/app-users.ts` en docs/app-gebruik.md.
 */
export default async function AdminAppUsers({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ groep?: string; status?: string; zoek?: string; sorteer?: string }>;
}) {
  const [{ locale: localeParam }, filters] = await Promise.all([params, searchParams]);
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  await requirePermission("home.edit");
  await requirePermission("users.view");
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const t = (dutch: string, english: string) => (nl ? dutch : english);

  const now = new Date();
  const population = parsePopulation(filters.groep);
  // Elk account zonder de app is gewoon elk account op de site: die lijst zegt niets.
  const everyAccount = isEveryAccount(population);
  const status: AppUserStatus = everyAccount ? "met" : parseStatus(filters.status);
  const sort = parseSort(filters.sorteer, population);
  const query = (filters.zoek ?? "").trim().slice(0, 100);

  const { value: everyone } = await appUsersCache.get(population, locale);
  warmAppAdmin("users", "30d", locale);
  const totals = appUserTotals(everyone, now);
  const rows = filterAppUsers(everyone, status, query, sort);

  const n = (value: number) => formatNumber(value, locale);
  const pct = (part: number, total: number) => (total > 0 ? formatPercent(part / total, locale) : "–");
  const dateFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const dayKey = (value: Date) => value.toLocaleDateString("en-CA", { timeZone: "Europe/Brussels" });
  const lastOpened = (value: Date) => {
    const days = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(value))) / 86_400_000);
    if (days === 0) return t("vandaag", "today");
    if (days === 1) return t("gisteren", "yesterday");
    if (days < 7) return t(`${days} dagen geleden`, `${days} days ago`);
    return dateFmt.format(value);
  };

  const href = (next: { groep?: AppUserPopulation; status?: AppUserStatus; sorteer?: AppUserSort }) => {
    const search = new URLSearchParams();
    const groep = next.groep ?? population;
    if (groep !== "praesidium") search.set("groep", groep);
    const nextStatus = next.status ?? (next.groep ? "alle" : status);
    if (nextStatus !== "alle" && !isEveryAccount(groep)) search.set("status", nextStatus);
    // Een andere groep begint met haar eigen standaardvolgorde.
    const nextSort = next.sorteer ?? (next.groep ? undefined : sort);
    if (nextSort && nextSort !== parseSort(undefined, groep)) search.set("sorteer", nextSort);
    if (query) search.set("zoek", query);
    const qs = search.toString();
    return `${base}/admin/app/gebruikers${qs ? `?${qs}` : ""}`;
  };

  const populations: Array<{ key: AppUserPopulation; label: string }> = [
    { key: "praesidium", label: t(`Praesidium ${formatWorkingYear(currentWorkingYear(now))}`, `Praesidium ${formatWorkingYear(currentWorkingYear(now))}`) },
    { key: "leden", label: t(`Leden ${formatWorkingYear(currentStudyYear(now))}`, `Members ${formatWorkingYear(currentStudyYear(now))}`) },
    { key: "alle", label: t("Elk account met de app", "Every account with the app") },
    { key: "buiten", label: t("Niet in het praesidium", "Not in the praesidium") },
    { key: "andere-faculteit", label: t("Niet aan de faculteit", "Not in the faculty") },
  ];
  const sorts: Array<{ key: AppUserSort; label: string }> = [
    { key: "nieuw", label: t("Nieuwste eerst", "Newest first") },
    { key: "naam", label: t("Op naam", "By name") },
  ];
  const statuses: Array<{ key: AppUserStatus; label: string }> = [
    { key: "alle", label: t("Iedereen", "Everyone") },
    { key: "met", label: t("Met de app", "With the app") },
    { key: "zonder", label: t("Zonder de app", "Without the app") },
  ];
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm ${
      active ? "border-vtk-ink bg-vtk-ink text-vtk-surface" : "border-vtk-blue/15 text-vtk-ink hover:bg-vtk-blue-soft/60"
    }`;
  const groupName = populations.find((entry) => entry.key === population)?.label ?? "";
  // Bij het praesidium is de post de reden dat iemand in de lijst staat; bij de
  // leden en elk account zie je zo wie van het praesidium is. Buiten het
  // praesidium is de kolom altijd leeg.
  const showPosts = population !== "buiten";
  // Enkel in de groep buiten de faculteit: of KU Leuven dat zei, of het nooit vroeg.
  const showFaculty = population === "andere-faculteit";
  const columns = 6 + (showPosts ? 1 : 0) + (showFaculty ? 1 : 0);

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-zinc-500">
        {t(
          "Wie de VTK-app heeft en wie niet. De app hebben betekent hier: ooit ingelogd in de app. Wie de app installeerde maar nooit inlogde, is niet te herkennen en staat bij zonder de app. Wat iemand in de app doet, staat hier niet, behalve de studietijd: hoeveel uur iemand al via de app heeft gestudeerd staat per persoon in de laatste kolom.",
          "Who has the VTK app and who does not. Having the app means here: signed in to the app at some point. Someone who installed it but never signed in cannot be recognised and is listed without the app. What someone does in the app is not shown here, apart from study time: how many hours someone has already studied through the app is shown per person in the last column.",
        )}
      </p>

      <nav className="flex flex-wrap gap-2" aria-label={t("Groep", "Group")}>
        {populations.map((option) => (
          <Link key={option.key} href={href({ groep: option.key })} aria-current={population === option.key ? "page" : undefined} className={chip(population === option.key)}>
            {option.label}
          </Link>
        ))}
      </nav>

      {showFaculty ? (
        <p className="max-w-3xl text-sm text-zinc-500">
          {t(
            "Wie de app heeft, maar volgens de KU Leuven-login niet aan de faculteit Ingenieurswetenschappen studeert: studenten die niet tot de kring horen. Wie sinds die controle bestaat nog niet via KU Leuven inlogde, is nooit gecontroleerd en staat er ook bij; dat is niet hetzelfde als een andere faculteit.",
            "Who has the app but, according to the KU Leuven login, does not study at the Faculty of Engineering Science: students outside the association. Anyone who has not signed in through KU Leuven since that check exists was never checked and is listed too; that is not the same as another faculty.",
          )}
        </p>
      ) : null}

      <div className="ticket-admin">
        <div className="ticket-admin-metrics" aria-label={t("Wie heeft de app", "Who has the app")}>
          {everyAccount ? (
            <AdminMetric icon={UsersRound} label={t("Accounts met de app", "Accounts with the app")} value={n(totals.withApp)} />
          ) : (
            <AdminMetric
              icon={UsersRound}
              label={t("Heeft de app", "Has the app")}
              value={pct(totals.withApp, totals.total)}
              detail={t(`${n(totals.withApp)} van ${n(totals.total)}; ${n(totals.total - totals.withApp)} zonder`, `${n(totals.withApp)} of ${n(totals.total)}; ${n(totals.total - totals.withApp)} without`)}
              tone={totals.total > 0 && totals.withApp / totals.total >= 0.5 ? "success" : "default"}
            />
          )}
          {population === "alle" || population === "leden" ? (
            <AdminMetric
              icon={UserRoundX}
              label={t("Niet in het praesidium", "Not in the praesidium")}
              value={n(totals.outsidePraesidium)}
              detail={t(
                `van ${n(totals.withApp)} met de app; ${n(totals.withApp - totals.outsidePraesidium)} van het praesidium`,
                `of ${n(totals.withApp)} with the app; ${n(totals.withApp - totals.outsidePraesidium)} in the praesidium`,
              )}
            />
          ) : null}
          {showFaculty ? (
            <AdminMetric
              icon={CircleHelp}
              label={t("Nooit gecontroleerd", "Never checked")}
              value={n(totals.facultyUnknown)}
              detail={t(
                `${n(totals.withApp - totals.facultyUnknown)} volgens KU Leuven van een andere faculteit`,
                `${n(totals.withApp - totals.facultyUnknown)} in another faculty according to KU Leuven`,
              )}
            />
          ) : null}
          <AdminMetric
            icon={Smartphone}
            label="iPhone / Android"
            value={`${n(totals.ios)} / ${n(totals.android)}`}
            detail={t("wie beide heeft, telt dubbel", "both counted twice")}
          />
          <AdminMetric
            icon={BellOff}
            label={t("Niet meer geopend", "Not opened lately")}
            value={n(totals.dormant)}
            detail={t("30 dagen niet geopend", "not opened in 30 days")}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <MemberSearch
          key={population}
          initialQuery={query}
          placeholder={showPosts ? t("Zoek op naam, e-mail of post", "Search by name, email or post") : t("Zoek op naam, e-mail of r-nummer", "Search by name, email or r-number")}
          ariaLabel={t("Personen zoeken", "Search people")}
        />
        {!everyAccount ? (
          <nav className="flex flex-wrap gap-2" aria-label={t("Met of zonder de app", "With or without the app")}>
            {statuses.map((option) => (
              <Link key={option.key} href={href({ status: option.key })} aria-current={status === option.key ? "page" : undefined} className={chip(status === option.key)}>
                {option.label}
              </Link>
            ))}
          </nav>
        ) : null}
        <nav className="flex flex-wrap gap-2" aria-label={t("Volgorde", "Order")}>
          {sorts.map((option) => (
            <Link key={option.key} href={href({ sorteer: option.key })} aria-current={sort === option.key ? "page" : undefined} className={chip(sort === option.key)}>
              {option.label}
            </Link>
          ))}
        </nav>
      </div>

      <p className="text-sm text-zinc-500">
        {t(`${n(rows.length)} van ${n(everyone.length)} in ${groupName}.`, `${n(rows.length)} of ${n(everyone.length)} in ${groupName}.`)}
        {sort === "nieuw"
          ? ` ${t("Wie de app het laatst kreeg, staat bovenaan.", "Whoever got the app most recently is listed first.")}`
          : status === "alle"
            ? ` ${t("Wie de app niet heeft, staat bovenaan.", "Those without the app are listed first.")}`
            : null}
      </p>

      <div className="ticket-admin-table-wrap">
        <table className="ticket-admin-table vtk-appusers-table" data-compact>
          <thead>
            <tr>
              <th>{t("Naam", "Name")}</th>
              {showPosts ? <th>{t("Post", "Post")}</th> : null}
              {showFaculty ? <th>{t("Faculteit", "Faculty")}</th> : null}
              <th>App</th>
              <th>{t("App sinds", "App since")}</th>
              <th>{t("Laatst geopend", "Last opened")}</th>
              <th>{t("Meldingen", "Notifications")}</th>
              <th>{t("Studeren", "Studying")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <LinkedRow key={row.userId} href={`${base}/admin/gebruikers/${row.userId}`}>
                <td data-wrap="true" data-wide>
                  <Link href={`${base}/admin/gebruikers/${row.userId}`} className="font-medium text-vtk-ink">
                    {row.name}
                  </Link>
                  <span className="block text-xs text-[#5c667f]">{row.email}</span>
                </td>
                {showPosts ? <td data-wrap="true" data-wide data-label={t("Post", "Post")}>{row.posts.length ? row.posts.join(", ") : "–"}</td> : null}
                {showFaculty ? (
                  <td data-wrap="true" data-label={t("Faculteit", "Faculty")}>
                    {row.faculty === "onbekend" ? (
                      <span className="text-[#5c667f]">{t("nooit gecontroleerd", "never checked")}</span>
                    ) : (
                      t("andere faculteit", "other faculty")
                    )}
                  </td>
                ) : null}
                <td data-wrap="true" data-wide data-label="App">
                  {row.app ? (
                    <>
                      <strong>{row.app.platforms.map((platform) => (platform === "ios" ? "iPhone" : "Android")).join(" en ")}</strong>
                      {row.app.appVersion ? (
                        <span className="block text-xs text-[#5c667f]">
                          {t("versie", "version")} {row.app.appVersion}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-[#5c667f]">{t("Geen app", "No app")}</span>
                  )}
                </td>
                <td data-label={t("App sinds", "App since")}>{row.app ? dateFmt.format(row.app.firstSeenAt) : "–"}</td>
                <td data-label={t("Laatst geopend", "Last opened")}>{row.app ? lastOpened(row.app.lastSeenAt) : "–"}</td>
                <td data-label={t("Meldingen", "Notifications")}>{row.app ? (row.app.pushEnabled === null ? t("niet gevraagd", "not asked") : row.app.pushEnabled ? t("aan", "on") : t("uit", "off")) : "–"}</td>
                <td data-label={t("Studeren", "Studying")}>{row.study ? formatStudySeconds(row.study.seconds, nl) : "–"}</td>
              </LinkedRow>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns} className="py-6 text-center text-[#5c667f]">
                  {query
                    ? t("Niemand die past bij deze zoekterm.", "Nobody matches this search.")
                    : status === "zonder"
                      ? t("Iedereen in deze groep heeft de app.", "Everyone in this group has the app.")
                      : status === "met"
                        ? t("Niemand in deze groep heeft de app.", "Nobody in this group has the app.")
                        : t("Deze groep is nog leeg.", "This group is still empty.")}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
