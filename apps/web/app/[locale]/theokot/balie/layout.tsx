import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ClipboardList, HandPlatter, ListChecks } from "lucide-react";
import { hasLocale } from "@/lib/locale";
import { getActualSession } from "@/lib/session";
import { currentCounterDevice, getCounterActor } from "@/lib/theokotCounter-server";
import { ModuleTabNav, type ModuleTab } from "@/components/admin/ModuleTabs";
import { CounterSignOutForm } from "@/components/theokot/CounterSignOutForm";

import "@/app/design/vtk-basic.css";
import "@/app/design/vtk-ticket-admin.css";

const ICON = { "aria-hidden": true, size: 15, strokeWidth: 1.8 } as const;

/**
 * De afhaalbalie buiten de admin, voor shifters en voor de balie-pc: de balie
 * zelf, het overzicht per dag en de lijst bestelde broodjes, in tabbladen.
 *
 * Wie hier staat, is ofwel een account met `theokot.pickup`, ofwel de pc die als
 * balie gekoppeld is (`lib/theokotCounter-server.ts`). Zonder één van beide
 * tekent de layout niets: de pagina toont dan zelf de vraag om in te loggen,
 * met haar eigen kop.
 */
export default async function TheokotCounterLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/theokot/balie`;
  const [actor, device, session] = await Promise.all([
    getCounterActor(),
    currentCounterDevice(),
    getActualSession(),
  ]);
  if (!actor) return children;

  const tabs: ModuleTab[] = [
    { href: base, label: nl ? "Afhaalbalie" : "Pickup counter", icon: <HandPlatter {...ICON} />, segments: [null] },
    {
      href: `${base}/overzicht`,
      label: nl ? "Overzicht per dag" : "Daily overview",
      icon: <ClipboardList {...ICON} />,
      segments: ["overzicht"],
    },
    {
      href: `${base}/turflijst`,
      label: nl ? "Lijst bestelde broodjes" : "Ordered sandwiches list",
      icon: <ListChecks {...ICON} />,
      segments: ["turflijst"],
    },
  ];

  return (
    <div className="vtk-page">
      <header className="vtk-page-head print:hidden">
        <div>
          <h1 className="vtk-page-title">{nl ? "Afhaalbalie" : "Pickup counter"}</h1>
          {device ? (
            <p className="vtk-page-subtitle">
              {nl
                ? `Gekoppelde balie-pc: ${device.label}. Hier hoeft niemand in te loggen.`
                : `Linked counter PC: ${device.label}. Nobody needs to log in here.`}
            </p>
          ) : null}
        </div>
      </header>
      <div className="vtk-page-shell space-y-5">
        {device && session ? (
          <SignedInOnCounter
            nl={nl}
            name={session.user.name}
            ownName={actor.kind === "user"}
          />
        ) : null}
        <div className="print:hidden">
          <ModuleTabNav label={nl ? "Afhaalbalie" : "Pickup counter"} tabs={tabs} />
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Wie zich op de balie-pc aanmeldt, laat daar zijn account achter voor de
 * shifters na hem. Dat is het probleem dat de balie-pc oplost, dus de pagina
 * zegt het zolang het zo is, met de knop om het op te lossen ernaast.
 */
function SignedInOnCounter({ nl, name, ownName }: { nl: boolean; name: string; ownName: boolean }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vtk-navy/15 bg-vtk-surface px-4 py-3 text-sm shadow-[inset_3px_0_0_var(--yellow)] print:hidden"
    >
      <p className="max-w-prose text-vtk-ink">
        {nl ? (
          <>
            Je bent op deze balie-pc ingelogd als <strong>{name}</strong>.{" "}
            {ownName ? "Wat je hier afhaalt, staat op jouw naam. " : ""}
            Log uit voor je de pc aan de shifters laat.
          </>
        ) : (
          <>
            You are logged in on this counter PC as <strong>{name}</strong>.{" "}
            {ownName ? "What you hand out here is recorded under your name. " : ""}
            Log out before you leave the PC to the shifters.
          </>
        )}
      </p>
      <CounterSignOutForm nl={nl} />
    </div>
  );
}
