import Link from "@/components/ui/Link";
import type { LucideIcon } from "lucide-react";
import { currentWorkingYear, formatWorkingYear, workingYearStart } from "@/lib/workingYear";

/**
 * Wat de statistieken van de app en die van Blokken delen: de keuze van de periode
 * (`?periode=`) en de kop van een sectie.
 */

export type Period = "7d" | "30d" | "90d" | "jaar" | "alles";

export function periodFrom(raw: string | undefined): Period {
  return raw === "7d" || raw === "90d" || raw === "jaar" || raw === "alles" ? raw : "30d";
}

/** Het begin van de periode, of null voor "alles". */
export function periodStart(period: Period, now: Date): Date | null {
  if (period === "7d") return new Date(now.getTime() - 7 * 86_400_000);
  if (period === "30d") return new Date(now.getTime() - 30 * 86_400_000);
  if (period === "90d") return new Date(now.getTime() - 90 * 86_400_000);
  if (period === "jaar") return workingYearStart(currentWorkingYear(now));
  return null;
}

export function PeriodNav({
  period,
  href,
  nl,
  now,
  updatedAt,
}: {
  period: Period;
  href: string;
  nl: boolean;
  now: Date;
  /** Wanneer de cijfers berekend werden (lib/appAdminCache.ts); ze kunnen tot tien minuten oud zijn. */
  updatedAt?: Date;
}) {
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const year = currentWorkingYear(now);
  const periods: Array<{ key: Period; label: string }> = [
    { key: "7d", label: t("Laatste 7 dagen", "Last 7 days") },
    { key: "30d", label: t("Laatste 30 dagen", "Last 30 days") },
    { key: "90d", label: t("Laatste 90 dagen", "Last 90 days") },
    { key: "jaar", label: t(`Werkingsjaar ${formatWorkingYear(year)}`, `Working year ${formatWorkingYear(year)}`) },
    { key: "alles", label: t("Alles", "All time") },
  ];
  return (
    <nav className="flex flex-wrap gap-2" aria-label={t("Periode", "Period")}>
      {periods.map((option) => (
        <Link
          key={option.key}
          href={`${href}${option.key === "30d" ? "" : `?periode=${option.key}`}`}
          aria-current={period === option.key ? "page" : undefined}
          className={`rounded-full border px-3 py-1.5 text-sm ${
            period === option.key
              ? "border-vtk-ink bg-vtk-ink text-vtk-surface"
              : "border-vtk-blue/15 text-vtk-ink hover:bg-vtk-blue-soft/60"
          }`}
        >
          {option.label}
        </Link>
      ))}
      {updatedAt ? (
        <span className="ml-auto self-center text-xs tabular-nums text-vtk-muted">
          {t("Berekend om", "Computed at")}{" "}
          {updatedAt.toLocaleTimeString(nl ? "nl-BE" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" })}
        </span>
      ) : null}
    </nav>
  );
}

export function SectionHead({ id, icon: Icon, title, intro }: { id: string; icon: LucideIcon; title: string; intro?: string }) {
  return (
    <div className="ticket-admin-section-head">
      <div className="ticket-admin-section-heading">
        <span className="ticket-admin-section-icon">
          <Icon aria-hidden="true" size={17} />
        </span>
        <div>
          <h2 id={id}>{title}</h2>
          {intro ? <p>{intro}</p> : null}
        </div>
      </div>
    </div>
  );
}
