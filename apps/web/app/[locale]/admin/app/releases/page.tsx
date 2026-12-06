import { notFound } from "next/navigation";
import { CheckCircle2, CircleDashed, ExternalLink, Loader2, XCircle } from "lucide-react";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import {
  RELEASE_APPS,
  currentAppVersion,
  getReleaseLog,
  getReleaseToken,
  hasRecentDispatch,
  listReleaseRuns,
  type ReleaseApp,
  type ReleaseLogEntry,
  type ReleaseRun,
} from "@/lib/app-releases";
import { ReleaseForm } from "./ReleaseForm";
import { TokenForm } from "./TokenForm";
import { AutoRefresh } from "./AutoRefresh";

export const dynamic = "force-dynamic";

/**
 * Admin › Website › App › App releases: een build van de VTK-app of SchussElo
 * starten op GitHub Actions en indienen bij Apple en Google, zonder EAS en zijn
 * limiet van 15 builds per platform per maand. De builds zijn workflows in de repo
 * van elke app; hier start je ze en volg je ze. Zie docs/app-releases.md.
 */
export default async function AdminAppReleases({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const session = await requirePermission("app.release");
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);

  const { token, source } = await getReleaseToken();
  const log = await getReleaseLog();
  const apps = await Promise.all(
    RELEASE_APPS.map(async (app) => {
      if (!token) return { app, version: null, runs: [] as ReleaseRun[], error: false };
      try {
        const [version, runs] = await Promise.all([currentAppVersion(token, app), listReleaseRuns(token, app)]);
        return { app, version, runs, error: false };
      } catch (error) {
        console.error(`[app-releases] runs van ${app.name} niet te lezen`, error);
        return { app, version: null, runs: [] as ReleaseRun[], error: true };
      }
    }),
  );

  const recentDispatch = hasRecentDispatch(log);
  const running = apps.some(({ runs }) => runs.some((run) => run.status !== "completed"));

  return (
    <div className="max-w-4xl space-y-8">
      <AutoRefresh active={running || recentDispatch} />
      <div>
        <h2 className="text-lg font-semibold">{t("App releases", "App releases")}</h2>
        <p className="mt-1 text-sm text-zinc-500">
          {t(
            "Een build voor iOS en Android, gebouwd op GitHub Actions in plaats van bij Expo, en desgewenst meteen naar TestFlight en de Play Console. Expo bouwt maar 15 keer per platform per maand; GitHub is voor onze publieke repo's gratis en onbeperkt. Een build duurt tien tot veertig minuten.",
            "A build for iOS and Android, built on GitHub Actions instead of at Expo, and optionally sent straight to TestFlight and the Play Console. Expo only builds 15 times per platform per month; GitHub is free and unlimited for our public repos. A build takes ten to forty minutes.",
          )}
        </p>
        {!token ? (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            {session.user.isSuperAdmin
              ? t("Zet eerst onderaan een GitHub-token.", "Set a GitHub token at the bottom first.")
              : t("Er is nog geen GitHub-token. Vraag het aan een superadmin van IT.", "No GitHub token yet. Ask a superadmin in IT.")}
          </p>
        ) : null}
      </div>

      {apps.map(({ app, version, runs, error }) => (
        <section key={app.key} aria-labelledby={`release-${app.key}`} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id={`release-${app.key}`} className="text-base font-semibold">
              {app.name}
              {version ? <span className="ml-2 text-sm font-normal text-zinc-500">{t(`versie ${version} op ${app.ref}`, `version ${version} on ${app.ref}`)}</span> : null}
            </h3>
            <span className="flex gap-3 text-sm">
              <a className="underline" href={`https://github.com/${app.repo}/actions`} target="_blank" rel="noreferrer">
                GitHub Actions
              </a>
              <a className="underline" href={app.consoles.ios} target="_blank" rel="noreferrer">
                App Store Connect
              </a>
              <a className="underline" href={app.consoles.android} target="_blank" rel="noreferrer">
                Play Console
              </a>
            </span>
          </div>

          <ReleaseForm appKey={app.key} appName={app.name} version={version ?? ""} nl={nl} disabled={!token} />

          {error ? (
            <p className="text-sm text-red-700">
              {t("De builds van GitHub konden niet gelezen worden. Is de token nog geldig?", "Could not read the builds from GitHub. Is the token still valid?")}
            </p>
          ) : (
            <RunList app={app} runs={runs} log={log} nl={nl} />
          )}
        </section>
      ))}

      {session.user.isSuperAdmin ? (
        <section aria-labelledby="release-token-head" className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5">
          <h3 id="release-token-head" className="text-base font-semibold">
            {t("GitHub-token", "GitHub token")}
          </h3>
          <TokenForm source={source} nl={nl} />
        </section>
      ) : null}
    </div>
  );
}

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  timeZone: "Europe/Brussels",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
};

function RunList({ app, runs, log, nl }: { app: ReleaseApp; runs: ReleaseRun[]; log: ReleaseLogEntry[]; nl: boolean }) {
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  if (runs.length === 0) {
    return <p className="text-sm text-zinc-500">{t("Nog geen builds.", "No builds yet.")}</p>;
  }
  const time = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", TIME_OPTIONS);
  const byRun = new Map(log.filter((entry) => entry.app === app.key && entry.runId).map((entry) => [entry.runId, entry]));

  return (
    <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
      {runs.slice(0, 8).map((run) => {
        const started = byRun.get(run.id);
        return (
          <li key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <RunStatus run={run} nl={nl} />
            <span className="w-16 shrink-0 font-medium">{run.platform === "ios" ? "iOS" : "Android"}</span>
            <span className="min-w-0 flex-1 truncate">{run.title}</span>
            <span className="text-zinc-500">
              {time.format(new Date(run.createdAt))}
              {started ? ` · ${started.by}` : ""}
            </span>
            <a href={run.url} target="_blank" rel="noreferrer" className="text-zinc-500 hover:text-zinc-900" title={t("Run op GitHub", "Run on GitHub")}>
              <ExternalLink aria-hidden="true" size={15} />
              <span className="sr-only">{t(`Run ${run.runNumber} op GitHub`, `Run ${run.runNumber} on GitHub`)}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function RunStatus({ run, nl }: { run: ReleaseRun; nl: boolean }) {
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  if (run.status !== "completed") {
    const queued = run.status === "queued" || run.status === "waiting" || run.status === "requested" || run.status === "pending";
    return (
      <span className="flex w-28 shrink-0 items-center gap-1.5 text-amber-700">
        {queued ? <CircleDashed aria-hidden="true" size={15} /> : <Loader2 aria-hidden="true" size={15} className="animate-spin" />}
        {queued ? t("In de rij", "Queued") : t("Bezig", "Running")}
      </span>
    );
  }
  if (run.conclusion === "success") {
    return (
      <span className="flex w-28 shrink-0 items-center gap-1.5 text-green-700">
        <CheckCircle2 aria-hidden="true" size={15} />
        {t("Gelukt", "Succeeded")}
      </span>
    );
  }
  return (
    <span className="flex w-28 shrink-0 items-center gap-1.5 text-red-700">
      <XCircle aria-hidden="true" size={15} />
      {run.conclusion === "cancelled" ? t("Geannuleerd", "Cancelled") : t("Mislukt", "Failed")}
    </span>
  );
}
