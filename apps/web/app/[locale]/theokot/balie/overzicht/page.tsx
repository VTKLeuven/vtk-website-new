import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { staticMetadata } from "@/lib/pageMetadata";
import { getCounterActor } from "@/lib/theokotCounter-server";
import { TheokotOverview } from "@/app/[locale]/admin/theokot/(broodjes)/overzicht/TheokotOverview";
import { CounterAccessGate } from "../CounterAccessGate";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(locale)) return {};
  return staticMetadata("theokotCounter", "/theokot/balie/overzicht", locale, { noIndex: true });
}

/**
 * Het overzicht per dag aan de balie: wie nog moet komen en wie al opgehaald
 * heeft. Altijd zonder de cijfers en knoppen van `theokot.manage`, ook voor wie
 * dat recht heeft: dat is de admin, dit is de balie.
 */
export default async function TheokotCounterOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const actor = await getCounterActor();
  if (!actor) return <CounterAccessGate locale={locale} path="/theokot/balie/overzicht" />;

  const { date } = await searchParams;
  return (
    <TheokotOverview
      locale={locale}
      date={date}
      caps={{ manage: false, pickup: true }}
      path="/theokot/balie/overzicht"
    />
  );
}
