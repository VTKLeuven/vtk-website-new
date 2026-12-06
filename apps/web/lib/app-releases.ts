import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { decryptSecret } from "./secrets";

/**
 * App releases (Admin › App › App releases): een build van een van onze apps
 * starten op GitHub Actions, zonder EAS, en ze indienen bij Apple of Google. De
 * builds zelf zijn workflows in de repo van de app (`ios-release.yml`,
 * `android-release.yml`); de site start ze met een `workflow_dispatch` en leest
 * hun stand terug. Zie docs/app-releases.md.
 *
 * Waarom niet EAS: dat bouwt 15 keer per platform per maand. De runners van
 * GitHub zijn gratis en onbeperkt voor een publieke repo, ook die met macOS.
 */

export type ReleasePlatform = "ios" | "android";

export type ReleaseApp = {
  key: string;
  name: string;
  /** owner/naam op GitHub. */
  repo: string;
  ref: string;
  workflows: Record<ReleasePlatform, string>;
  /** Waar je na de build verder gaat: de build aan een versie koppelen en indienen. */
  consoles: Record<ReleasePlatform, string>;
};

export const RELEASE_APPS: ReleaseApp[] = [
  {
    key: "vtk",
    name: "VTK",
    repo: "VTKLeuven/vtk-app",
    ref: "main",
    workflows: { ios: "ios-release.yml", android: "android-release.yml" },
    consoles: {
      ios: "https://appstoreconnect.apple.com/apps/6836990808/distribution",
      android: "https://play.google.com/console",
    },
  },
  {
    key: "schuss",
    name: "SchussElo",
    repo: "d1ff1cult0/schuss-elo",
    ref: "main",
    workflows: { ios: "ios-release.yml", android: "android-release.yml" },
    consoles: {
      ios: "https://appstoreconnect.apple.com/apps/6843307684/distribution",
      android: "https://play.google.com/console",
    },
  },
];

export function releaseApp(key: string): ReleaseApp | null {
  return RELEASE_APPS.find((app) => app.key === key) ?? null;
}

export const ANDROID_TRACKS = ["internal", "production"] as const;
export const ANDROID_STATUSES = ["draft", "completed"] as const;

export type ReleaseRequest = {
  platform: ReleasePlatform;
  version: string;
  /** Na de build naar TestFlight of de Play Console. */
  submit: boolean;
  track: (typeof ANDROID_TRACKS)[number];
  status: (typeof ANDROID_STATUSES)[number];
  /** Nodig zolang Google Play een app in concept of na afkeuring niet automatisch wil indienen. */
  changesNotSentForReview?: boolean;
  notes: string;
};

/**
 * De inputs van de workflow. Ze volgen de namen in `android-release.yml` van
 * vtk-app (die van SchussElo neemt dezelfde over) en `ios-release.yml`. Een
 * `workflow_dispatch` neemt enkel strings aan.
 */
export function workflowInputs(request: ReleaseRequest): Record<string, string> {
  if (request.platform === "ios") {
    return { upload_to_testflight: String(request.submit), version_name: request.version };
  }
  const trimmedNotes = request.notes.trim();
  const cappedNotes = trimmedNotes ? Array.from(trimmedNotes).slice(0, 500).join("") : "";
  return {
    upload_to_play: String(request.submit),
    track: request.track,
    release_status: request.status,
    changes_not_sent_for_review: String(Boolean(request.changesNotSentForReview)),
    version_name: request.version,
    ...(cappedNotes ? { release_notes: cappedNotes } : {}),
  };
}

// --- de token ---------------------------------------------------------------

export const APP_RELEASES_SETTING = "appReleases.config";

type StoredConfig = { tokenEnc?: string };

/**
 * De GitHub-token die de workflows start. Een classic token met de scope `repo`
 * van iemand met schrijfrechten op elke repo hierboven (een fine-grained token
 * kan maar bij één eigenaar). In de database, versleuteld, en anders uit de
 * omgeving (`APP_RELEASES_GITHUB_TOKEN`).
 */
export async function getReleaseToken(): Promise<{ token: string | null; source: "database" | "environment" | null }> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: APP_RELEASES_SETTING } });
    const stored = (row?.value ?? null) as StoredConfig | null;
    if (stored?.tokenEnc) return { token: decryptSecret(stored.tokenEnc), source: "database" };
  } catch (error) {
    console.error("[app-releases] token niet te lezen", error);
  }
  const env = process.env.APP_RELEASES_GITHUB_TOKEN?.trim();
  return env ? { token: env, source: "environment" } : { token: null, source: null };
}

// --- wie wat startte ----------------------------------------------------------

export const APP_RELEASES_LOG_SETTING = "appReleases.log";
const LOG_LIMIT = 60;

/**
 * GitHub zegt wie de run startte (de eigenaar van de token), niet wie op de site
 * op de knop drukte. Dat houden we zelf bij, per run.
 */
export type ReleaseLogEntry = {
  app: string;
  platform: ReleasePlatform;
  runId: number | null;
  version: string;
  submit: boolean;
  track?: string;
  status?: string;
  by: string;
  at: string;
};

export async function getReleaseLog(): Promise<ReleaseLogEntry[]> {
  const row = await prisma.setting.findUnique({ where: { key: APP_RELEASES_LOG_SETTING } });
  return Array.isArray(row?.value) ? (row.value as unknown as ReleaseLogEntry[]) : [];
}

export async function addReleaseLog(entries: ReleaseLogEntry[]): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const row = await tx.setting.findUnique({ where: { key: APP_RELEASES_LOG_SETTING } });
    const existing = Array.isArray(row?.value) ? (row.value as unknown as ReleaseLogEntry[]) : [];
    const value = [...entries, ...existing].slice(0, LOG_LIMIT) as unknown as Prisma.InputJsonValue;
    await tx.setting.upsert({
      where: { key: APP_RELEASES_LOG_SETTING },
      create: { key: APP_RELEASES_LOG_SETTING, value },
      update: { value },
    });
  });
}

/**
 * Koppelt een run van GitHub aan wie op de site op de knop drukte. Eerst op
 * exact runId; als GitHub 204 zonder runId teruggaf, op app + platform binnen
 * twee minuten van de starttijd.
 */
export function matchReleaseLog(
  appKey: string,
  run: Pick<ReleaseRun, "id" | "platform" | "createdAt">,
  log: ReleaseLogEntry[],
): ReleaseLogEntry | undefined {
  const exact = log.find((entry) => entry.app === appKey && entry.runId === run.id);
  if (exact) return exact;

  const runTime = new Date(run.createdAt).getTime();
  if (!Number.isFinite(runTime)) return undefined;

  let best: ReleaseLogEntry | undefined;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const entry of log) {
    if (entry.app !== appKey || entry.platform !== run.platform || entry.runId !== null) continue;
    const entryTime = new Date(entry.at).getTime();
    if (!Number.isFinite(entryTime)) continue;
    const delta = runTime - entryTime;
    if (delta < -10_000 || delta > 120_000) continue;
    const abs = Math.abs(delta);
    if (abs < bestDiff) {
      bestDiff = abs;
      best = entry;
    }
  }
  return best;
}

/** Startte iemand de laatste drie minuten een build? Dan staat ze misschien nog niet in de lijst van GitHub. */
export function hasRecentDispatch(log: ReleaseLogEntry[], now: Date = new Date()): boolean {
  return log.some((entry) => now.getTime() - new Date(entry.at).getTime() < 3 * 60_000);
}

// --- GitHub -----------------------------------------------------------------

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function classifyDispatchError(
  error: unknown,
): "GITHUB_UNAUTHORIZED" | "GITHUB_INVALID_INPUTS" | "GITHUB_FAILED" {
  if (error instanceof GitHubError) {
    if (error.status === 401 || error.status === 403) return "GITHUB_UNAUTHORIZED";
    if (error.status === 422) return "GITHUB_INVALID_INPUTS";
  }
  return "GITHUB_FAILED";
}

/** Controleert of een GitHub-token geldig is voor we ze versleuteld bewaren. */
export async function verifyReleaseToken(
  token: string,
): Promise<{ ok: true } | { ok: false; reason: "TOKEN_REJECTED" | "TOKEN_VERIFY_FAILED" }> {
  try {
    await github(token, "/user");
    return { ok: true };
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 401 || error.status === 403)) {
      return { ok: false, reason: "TOKEN_REJECTED" };
    }
    return { ok: false, reason: "TOKEN_VERIFY_FAILED" };
  }
}

async function github(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "vtk.be app releases",
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new GitHubError(`${init.method ?? "GET"} ${path}: ${res.status} ${body.slice(0, 300)}`, res.status);
  }
  return res;
}

/** Start de workflow. Geeft het id van de run terug als GitHub het meegeeft. */
export async function dispatchRelease(token: string, app: ReleaseApp, request: ReleaseRequest): Promise<number | null> {
  const res = await github(token, `/repos/${app.repo}/actions/workflows/${app.workflows[request.platform]}/dispatches`, {
    method: "POST",
    body: JSON.stringify({ ref: app.ref, inputs: workflowInputs(request), return_run_details: true }),
  });
  if (res.status === 204) return null;
  const body = (await res.json().catch(() => null)) as { workflow_run_id?: number } | null;
  return typeof body?.workflow_run_id === "number" ? body.workflow_run_id : null;
}

export type ReleaseRun = {
  id: number;
  platform: ReleasePlatform;
  title: string;
  status: "queued" | "in_progress" | "completed" | "waiting" | "requested" | "pending";
  conclusion: string | null;
  url: string;
  createdAt: string;
  updatedAt: string;
  runNumber: number;
};

type GitHubRun = {
  id: number;
  display_title: string;
  status: ReleaseRun["status"];
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  run_number: number;
};

/** De laatste runs van beide workflows, nieuwste eerst. */
export async function listReleaseRuns(token: string, app: ReleaseApp, perWorkflow = 6): Promise<ReleaseRun[]> {
  const platforms: ReleasePlatform[] = ["ios", "android"];
  const lists = await Promise.all(
    platforms.map(async (platform) => {
      try {
        const res = await github(token, `/repos/${app.repo}/actions/workflows/${app.workflows[platform]}/runs?per_page=${perWorkflow}`);
        const body = (await res.json()) as { workflow_runs: GitHubRun[] };
        return body.workflow_runs.map(
          (run): ReleaseRun => ({
            id: run.id,
            platform,
            title: run.display_title,
            status: run.status,
            conclusion: run.conclusion,
            url: run.html_url,
            createdAt: run.created_at,
            updatedAt: run.updated_at,
            runNumber: run.run_number,
          }),
        );
      } catch (error) {
        // Een workflow die er (nog) niet is, is geen reden om de andere niet te tonen.
        if (error instanceof GitHubError && error.status === 404) return [];
        throw error;
      }
    }),
  );
  return lists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** `expo.version` uit `app.json` op de branch die gebouwd wordt. */
export async function currentAppVersion(token: string, app: ReleaseApp): Promise<string | null> {
  try {
    const res = await github(token, `/repos/${app.repo}/contents/app.json?ref=${encodeURIComponent(app.ref)}`, {
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    const json = (await res.json()) as { expo?: { version?: unknown } };
    return typeof json.expo?.version === "string" ? json.expo.version : null;
  } catch {
    return null;
  }
}

export const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
