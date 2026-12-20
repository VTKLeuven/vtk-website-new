import { notFound } from "next/navigation";
import { hasPermission } from "@vtk/auth";
import { BarChart3, BookOpen, Building2, Gamepad2, Heart, Lightbulb, Link2, ListChecks, Rocket, UsersRound } from "lucide-react";
import { hasLocale } from "@/lib/locale";
import { getCurrentSession } from "@/lib/session";
import { ModuleAdminShell, type ModuleTab } from "@/components/admin/ModuleAdminShell";

const ICON = { "aria-hidden": true, size: 15, strokeWidth: 1.8 } as const;

/**
 * Admin › Website › App in tabbladen: de statistieken, die van Blokken (het studeren), wie de app heeft, de
 * links naar de winkels, welke spelletjes de app toont, de weetjes en
 * quizvragen van Spelen om na te lezen, de gebouwen van Blokken die je eerst
 * ontgrendelt, de easter eggs (koppels en kringlinten, ook met `users.search`), en App releases (builds starten en
 * indienen, met het eigen recht `app.release`).
 *
 * "Wie heeft de app" toont namen en e-mailadressen en volgt daarom ook
 * `users.view`, naast `home.edit` van de module zelf; de pagina controleert
 * beide nog eens.
 */
export default async function AdminAppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/app`;
  const session = await getCurrentSession();
  const can = (perm: Parameters<typeof hasPermission>[1]) => Boolean(session && hasPermission(session, perm));

  const tabs: ModuleTab[] = [];
  if (can("home.edit")) {
    tabs.push({ href: base, label: nl ? "Statistieken" : "Statistics", icon: <BarChart3 {...ICON} />, segments: [null] });
    tabs.push({ href: `${base}/blokken`, label: "Blokken", icon: <BookOpen {...ICON} />, segments: ["blokken"] });
    if (can("users.view")) {
      tabs.push({
        href: `${base}/gebruikers`,
        label: nl ? "Wie heeft de app" : "Who has the app",
        icon: <UsersRound {...ICON} />,
        segments: ["gebruikers"],
      });
    }
    tabs.push({ href: `${base}/links`, label: nl ? "Links naar de winkels" : "Store links", icon: <Link2 {...ICON} />, segments: ["links"] });
    tabs.push({ href: `${base}/spelletjes`, label: nl ? "Spelletjes" : "Games", icon: <Gamepad2 {...ICON} />, segments: ["spelletjes"] });
    tabs.push({ href: `${base}/weetjes`, label: nl ? "Weetjes" : "Facts", icon: <Lightbulb {...ICON} />, segments: ["weetjes"] });
    tabs.push({ href: `${base}/quizvragen`, label: nl ? "Quizvragen" : "Quiz questions", icon: <ListChecks {...ICON} />, segments: ["quizvragen"] });
    tabs.push({ href: `${base}/gebouwen`, label: nl ? "Gebouwen" : "Buildings", icon: <Building2 {...ICON} />, segments: ["gebouwen"] });
    if (can("users.search")) {
      tabs.push({ href: `${base}/easter-eggs`, label: "Easter eggs", icon: <Heart {...ICON} />, segments: ["easter-eggs"] });
    }
  }
  if (can("app.release")) {
    tabs.push({ href: `${base}/releases`, label: "App releases", icon: <Rocket {...ICON} />, segments: ["releases"] });
  }

  return (
    <ModuleAdminShell title="App" navLabel="App" tabs={tabs}>
      {children}
    </ModuleAdminShell>
  );
}
