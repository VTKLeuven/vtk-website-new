import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { pick, type Locale } from "@vtk/i18n";
import { listAccountingCodes } from "@/lib/accounting/server";
import { brusselsToday, cashRegisterAccess, getCashRegisterConfig, permanentPostsFor } from "@/lib/kassas/server";
import { toDateInputValue, workingYearOf } from "@/lib/rekeningen/expenses";
import { formatWorkingYear } from "@/lib/workingYear";
import { getCashBookConfig } from "@/lib/kassas/cashBookServer";
import { cashBookStart, permanentBookValueAt } from "@/lib/kassas/cashBook";
import { nextPieceNumber } from "@/lib/kassas/cashBookEntries";
import { prisma } from "@vtk/db";
import { saveCashRegisterConfigAction } from "@/app/actions/kassas";
import { saveCashBookSettingsAction } from "@/app/actions/cashBook";
import { SettingsForm } from "../SettingsForm";
import { kassaErrorMessages } from "../messages";
import { CashBookSettingsForm } from "../kasboek/CashBookSettingsForm";
import { cashBookErrorMessages } from "../kasboek/messages";

export default async function KassaInstellingen({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = nl ? "" : "/en";

  const access = await cashRegisterAccess(`${base}/inloggen?next=${base}/admin/kassas/instellingen`);
  if (!access.canManage) {
    return (
      <p className="text-sm text-vtk-muted">
        {nl
          ? "Enkel wie kassa's beheert, kan de instellingen aanpassen."
          : "Only cash register managers can change the settings."}
      </p>
    );
  }

  const [config, cashBook, posts, codes] = await Promise.all([
    getCashRegisterConfig(),
    getCashBookConfig(),
    permanentPostsFor(access),
    listAccountingCodes(),
  ]);
  // Wat elke vaste kassa op de ochtend van de startdag volgens haar tellingen
  // bevat: dat hoort in het beginsaldo, niet wat er die ochtend echt in zat.
  const startDate = cashBookStart(cashBook).date;
  const permanentEntries = startDate
    ? await prisma.permanentCashEntry.findMany({
        where: { groupId: { in: posts.map((post) => post.id) }, date: { lt: startDate } },
      })
    : [];
  const bookValues = startDate
    ? posts.map((post) => ({
        name: pick(post.nameNl, post.nameEn, locale),
        cents: permanentBookValueAt(
          permanentEntries.filter((entry) => entry.groupId === post.id),
          startDate,
        ),
      }))
    : [];
  const startYear = startDate ? workingYearOf(startDate) : null;
  const nextPiece =
    startYear !== null ? { yearLabel: formatWorkingYear(startYear), number: await nextPieceNumber(startYear) } : null;

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-lg font-semibold">{nl ? "Instellingen kassa's" : "Cash register settings"}</h2>
        <p className="mt-1 max-w-5xl text-sm text-vtk-muted">
          {nl
            ? "De bakjes en rekeningen die je bij het tellen aan een kassa hangt. Een kassa zonder Bancontact of Payconiq krijgt gewoon geen bakje; \"n.v.t.\" hoeft dus niet in de lijst."
            : "The terminals and accounts you attach to a register when counting it. A register without Bancontact or Payconiq simply gets none, so \"n/a\" does not need to be in the list."}
        </p>
      </header>

      <div className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <SettingsForm
          locale={locale}
          action={saveCashRegisterConfigAction}
          config={config}
          errorMessages={kassaErrorMessages(locale)}
        />
      </div>

      <section id="kasboek" aria-labelledby="kasboek-instellingen" className="scroll-mt-24 space-y-3">
        <header>
          <h2 id="kasboek-instellingen" className="text-lg font-semibold">
            {nl ? "Kasboek" : "Cash book"}
          </h2>
          <p className="mt-1 max-w-5xl text-sm text-vtk-muted">
            {nl
              ? "Waar het saldo in het kasboek begint, en met welke code de vaste kassa's erin komen."
              : "Where the balance in the cash book starts, and with which code the permanent registers go in."}
          </p>
        </header>
        <div className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
          <CashBookSettingsForm
            locale={locale}
            action={saveCashBookSettingsAction}
            config={cashBook}
            posts={posts.map((post) => ({ id: post.id, name: pick(post.nameNl, post.nameEn, locale) }))}
            codes={codes}
            bookValues={bookValues}
            nextPiece={nextPiece}
            today={toDateInputValue(brusselsToday())}
            errorMessages={cashBookErrorMessages(locale)}
          />
        </div>
      </section>
    </div>
  );
}
