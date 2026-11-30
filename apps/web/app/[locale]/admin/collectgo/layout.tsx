import { notFound } from "next/navigation";
import { PlugZap, ReceiptText, ShoppingBasket } from "lucide-react";
import { hasLocale } from "@/lib/locale";
import { getCurrentSession } from "@/lib/session";
import { collectGoAccess } from "@/lib/collectgo/access";
import { ModuleAdminShell, type ModuleTab } from "@/components/admin/ModuleAdminShell";

const ICON = { "aria-hidden": true, size: 15, strokeWidth: 1.8 } as const;

/**
 * Collect&Go in tabbladen: de bestellingen (elke post meldt hier haar
 * ordernummer), de kastickets die de site uit Xtra haalt (Beheer), en de
 * verbinding met Xtra (Beheer). Zie docs/collectgo.md.
 */
export default async function CollectGoLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/collectgo`;
  const session = await getCurrentSession();
  const access = session ? collectGoAccess(session) : null;

  const tabs: ModuleTab[] = [];
  if (access?.canOrder) {
    tabs.push({ href: base, label: nl ? "Bestellingen" : "Orders", icon: <ShoppingBasket {...ICON} />, segments: [null] });
  }
  if (access?.canManage) {
    tabs.push(
      {
        href: `${base}/kastickets`,
        label: nl ? "Kastickets" : "Receipts",
        icon: <ReceiptText {...ICON} />,
        segments: ["kastickets"],
        fallback: true,
      },
      { href: `${base}/verbinding`, label: nl ? "Verbinding" : "Connection", icon: <PlugZap {...ICON} />, segments: ["verbinding"] },
    );
  }

  return (
    <ModuleAdminShell
      title="Collect&Go"
      navLabel="Collect&Go"
      lead={
        nl
          ? "Op de factuur van Collect&Go staat geen ordernummer meer. Meld hier je bestelling; het kasticket uit Xtra komt er vanzelf bij."
          : "The Collect&Go invoice no longer shows the order number. Register your order here; the receipt from Xtra is matched automatically."
      }
      tabs={tabs}
    >
      {children}
    </ModuleAdminShell>
  );
}
