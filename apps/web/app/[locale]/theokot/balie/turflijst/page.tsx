import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { staticMetadata } from "@/lib/pageMetadata";
import { getCounterActor } from "@/lib/theokotCounter-server";
import { Turflijst } from "@/app/[locale]/admin/theokot/(broodjes)/turflijst/Turflijst";
import { CounterAccessGate } from "../CounterAccessGate";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(locale)) return {};
  return staticMetadata("theokotCounter", "/theokot/balie/turflijst", locale, { noIndex: true });
}

/** De lijst bestelde broodjes aan de balie: hoeveel van elk er gesmeerd moeten worden. */
export default async function TheokotCounterTallyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ date?: string; alles?: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const actor = await getCounterActor();
  if (!actor) return <CounterAccessGate locale={locale} path="/theokot/balie/turflijst" />;

  const { date, alles } = await searchParams;
  return <Turflijst locale={locale} date={date} alles={alles} path="/theokot/balie/turflijst" />;
}
