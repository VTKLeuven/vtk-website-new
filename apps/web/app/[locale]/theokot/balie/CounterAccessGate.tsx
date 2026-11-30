import type { Locale } from "@vtk/i18n";
import { PleaseLogin } from "@/components/site/pleaseLogin";
import { getCurrentSession } from "@/lib/session";

/**
 * Wat een pagina van de afhaalbalie toont aan wie er niet aan mag: geen account
 * met `theokot.pickup` en geen gekoppelde balie-pc. De layout tekent dan geen
 * kop, dus dit brengt zijn eigen schil mee (PleaseLogin heeft zelf een `h1`).
 */
export async function CounterAccessGate({ locale, path }: { locale: Locale; path: string }) {
  const nl = locale === "nl";
  const session = await getCurrentSession();
  if (!session) {
    return <PleaseLogin locale={locale} nextPath={`${nl ? "" : "/en"}${path}`} className="vtk-page-shell" />;
  }
  return (
    <div className="vtk-page">
      <div className="vtk-page-shell">
        <p className="text-sm text-vtk-muted">
          {nl ? "Je hebt geen toegang tot de afhaalbalie." : "You don't have access to the pickup counter."}
        </p>
      </div>
    </div>
  );
}
