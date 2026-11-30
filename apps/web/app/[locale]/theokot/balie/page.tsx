import type { Metadata } from "next";
import { staticMetadata } from "@/lib/pageMetadata";
import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import type { Locale } from "@vtk/i18n";
import Link from "@/components/ui/Link";
import { PickupCounter } from "@/components/theokot/PickupCounter";
import { getTheokotConfig } from "@/lib/theokot-server";
import { currentCounterDevice, getCounterActor } from "@/lib/theokotCounter-server";
import { cardReaderAtCounter, getCardTiles, listTodayCardPayments } from "@/lib/theokotCardPayment-server";
import { CounterAccessGate } from "./CounterAccessGate";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(locale)) return {};
  return staticMetadata("theokotCounter", "/theokot/balie", locale, { noIndex: true });
}

/**
 * Losstaande afhaalbalie buiten het admin-paneel. Twee wegen naar binnen: een
 * account met `theokot.pickup`, of de pc die als balie gekoppeld is, zodat
 * shifters er broodjes uitdelen zonder dat er een account op die pc openstaat.
 * Zie `lib/theokotCounter-server.ts`.
 */
export default async function TheokotBaliePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";

  const [actor, device] = await Promise.all([getCounterActor(), currentCounterDevice()]);
  if (!actor) return <CounterAccessGate locale={locale} path="/theokot/balie" />;

  const [config, cardReader] = await Promise.all([getTheokotConfig(), cardReaderAtCounter()]);
  // Met een SumUp aan deze pc: de kassa ernaast, want het scherm van de SumUp werkt niet.
  const sumup = cardReader
    ? await Promise.all([getCardTiles(), listTodayCardPayments(cardReader.readerId)]).then(([tiles, today]) => ({
        tiles,
        today,
      }))
    : null;

  return (
    <>
      <PickupCounter nl={nl} autoPickup={config.autoPickup} sumup={sumup} />
      {/* Enkel voor wie Theokot beheert, en niet op de pc die het al is. */}
      {actor.kind === "user" && actor.manage && !device ? (
        <p className="text-sm text-vtk-muted print:hidden">
          {nl ? "Staat deze pc aan de balie? " : "Is this the PC at the counter? "}
          <Link
            href={`${nl ? "" : "/en"}/theokot/balie/koppelen`}
            className="font-medium text-vtk-ink underline underline-offset-2"
          >
            {nl ? "Koppel ze als balie-pc" : "Link it as the counter PC"}
          </Link>
          {nl
            ? ", dan opent de balie hier voortaan zonder dat iemand ingelogd is."
            : ", and the counter opens here from now on without anyone logged in."}
        </p>
      ) : null}
    </>
  );
}
