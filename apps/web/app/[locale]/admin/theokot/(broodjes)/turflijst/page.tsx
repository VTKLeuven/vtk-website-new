import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { requireSession } from "@/lib/session";
import { Turflijst } from "./Turflijst";

/** De lijst bestelde broodjes in de admin; de balie-pc toont dezelfde op `/theokot/balie/turflijst`. */
export default async function TurflijstPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ date?: string; alles?: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const session = await requireSession(`${base}/inloggen?next=${base}/admin/theokot/turflijst`);
  const has = (p: string) => session.user.isSuperAdmin || session.permissions.includes(p);
  if (!has("theokot.pickup")) return <p className="text-sm text-zinc-500">{nl ? "Geen toegang." : "No access."}</p>;

  const { date, alles } = await searchParams;
  return <Turflijst locale={locale} date={date} alles={alles} path="/admin/theokot/turflijst" />;
}
