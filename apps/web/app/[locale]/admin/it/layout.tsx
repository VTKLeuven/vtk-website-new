import { notFound } from "next/navigation";
import { hasPermission } from "@vtk/auth";
import { Eye, HardDrive, Inbox, MonitorSmartphone, ScrollText, Settings2, Smartphone } from "lucide-react";
import { hasLocale } from "@/lib/locale";
import { getCurrentSession } from "@/lib/session";
import { ModuleAdminShell, type ModuleTab } from "@/components/admin/ModuleAdminShell";

const ICON = { "aria-hidden": true, size: 15, strokeWidth: 1.8 } as const;

/**
 * Alles onder /admin/it in tabbladen zoals Tickets. Elk tabblad volgt zijn
 * eigen recht, zoals in de zijbalk: de meeste zijn voor superadmins, het
 * adminlogboek voor `audit.view` en de 24UL-app voor `urenloopApp.manage`.
 * Elke pagina controleert dat zelf nog eens.
 *
 * In de zijbalk is dit één item, IT (naast Deur, Kluisbeheer en SSO & apps):
 * de tabbladen hieronder staan daar als verborgen items, zodat zoeken en een
 * pin ze nog vinden (zie `hidden` in lib/admin-nav.ts).
 *
 * Een authorisatievoorbeeld zet `isSuperAdmin` op false: dan vallen de
 * superadmin-tabbladen weg, net zoals de pagina's zelf dan een 404 geven.
 */
export default async function AdminItLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/it`;
  const session = await getCurrentSession();
  const superAdmin = Boolean(session?.user.isSuperAdmin);
  const can = (perm: Parameters<typeof hasPermission>[1]) => Boolean(session && hasPermission(session, perm));

  const tabs: ModuleTab[] = [];
  if (superAdmin) {
    tabs.push(
      { href: base, label: nl ? "Configuratie" : "Configuration", icon: <Settings2 {...ICON} />, segments: [null] },
      { href: `${base}/storage`, label: "Storage", icon: <HardDrive {...ICON} />, segments: ["storage"] },
    );
  }
  if (can("audit.view")) {
    tabs.push({ href: `${base}/logboek`, label: nl ? "Adminlogboek" : "Admin log", icon: <ScrollText {...ICON} />, segments: ["logboek"] });
  }
  if (superAdmin) {
    tabs.push(
      { href: `${base}/email-logboek`, label: nl ? "E-maillogboek" : "Email log", icon: <Inbox {...ICON} />, segments: ["email-logboek"] },
      { href: `${base}/preview`, label: nl ? "Authorisatievoorbeeld" : "Authorization preview", icon: <Eye {...ICON} />, segments: ["preview"] },
      { href: `${base}/flows`, label: nl ? "Mails & schermen" : "Emails & screens", icon: <MonitorSmartphone {...ICON} />, segments: ["flows"] },
    );
  }
  if (can("urenloopApp.manage")) {
    tabs.push({ href: `${base}/24ul-app`, label: "24UL App Download", icon: <Smartphone {...ICON} />, segments: ["24ul-app"] });
  }

  return (
    <ModuleAdminShell title="IT" navLabel="IT" tabs={tabs}>
      {children}
    </ModuleAdminShell>
  );
}
