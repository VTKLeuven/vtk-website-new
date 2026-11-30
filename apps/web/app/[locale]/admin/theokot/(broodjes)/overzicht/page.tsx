import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { requireSession } from "@/lib/session";
import { TheokotOverview } from "./TheokotOverview";

/** Het overzicht per verkoopdag in de admin; de balie-pc toont hetzelfde op `/theokot/balie/overzicht`. */
export default async function TheokotOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const session = await requireSession(`${base}/inloggen?next=${base}/admin/theokot/overzicht`);
  const has = (p: string) => session.user.isSuperAdmin || session.permissions.includes(p);
  const caps = { manage: has("theokot.manage"), pickup: has("theokot.pickup") };
  if (!caps.pickup) return <p className="text-sm text-zinc-500">{nl ? "Geen toegang." : "No access."}</p>;

  const { date } = await searchParams;
  return <TheokotOverview locale={locale} date={date} caps={caps} path="/admin/theokot/overzicht" />;
}
