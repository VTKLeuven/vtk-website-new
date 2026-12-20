import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import Link from "@/components/ui/Link";
import { ConfirmIconButton, DeleteIconButton } from "@/components/ui/DeleteIconButton";
import { InfoTip } from "@/components/ui/InfoTip";
import { AdminDisclosure } from "@/components/admin/AdminDisclosure";
import { UndoIcon } from "@/components/ui/icons";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { listAccountingCodes } from "@/lib/accounting/server";
import { getCashRegisterConfig } from "@/lib/kassas/server";
import { brusselsYMD, ymdKey } from "@/lib/brussels";
import { channelCodeOn } from "@/lib/inkomsten/match";
import { accountOn, CHANNEL_FROM_START } from "@/lib/inkomsten/overview";
import { formatCutoff, payoutGroupPeers } from "@/lib/inkomsten/bank";
import {
  getIncomeConfig,
  listClosedPeriods,
  listIncomeChannels,
  listIncomeNameRules,
} from "@/lib/inkomsten/server";
import {
  addIncomeChannelAccountAction,
  addIncomeChannelCodeAction,
  deleteIncomeChannelAccountAction,
  deleteIncomeChannelCodeAction,
  deleteIncomeNameRuleAction,
  reopenIncomePeriodAction,
  saveIncomeChannelAction,
  saveIncomeSettingsAction,
} from "@/app/actions/inkomsten";
import { incomeErrorMessages } from "../messages";
import { periodLabel, sourceLabel } from "../shared";
import { ChannelAccountForm, ChannelBasicsForm, ChannelCodeForm, FeeCodeForm, type PayoutWithField } from "./SettingsForms";

/**
 * Alles over VTK zelf, ingevuld door Beheer: de kostencode, op welke rekening
 * elk kanaal stort en onder welke code het standaard valt, de onthouden teksten
 * en de afgesloten periodes. Niets hiervan staat in de code; een kanaal
 * verschijnt hier vanzelf zodra een export het noemt.
 */
export default async function IncomeSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const session = await requirePermission("income.manage");
  const canManageCodes = session.user.isSuperAdmin || session.permissions.includes("accounting.manage");

  const [config, codes, channels, rules, periods, cashConfig] = await Promise.all([
    getIncomeConfig(),
    listAccountingCodes(),
    listIncomeChannels(),
    listIncomeNameRules(),
    listClosedPeriods(),
    getCashRegisterConfig(),
  ]);
  const errorMessages = incomeErrorMessages(locale);
  const common = { locale, errorMessages } as const;
  const date = (value: Date) => value.toLocaleDateString(nl ? "nl-BE" : "en-GB", { timeZone: "UTC" });
  const day = (value: Date) => value.toISOString().slice(0, 10);
  const today = ymdKey(brusselsYMD(new Date()));
  // "vanaf 1/10/2026", of "vanaf het begin" voor de eerste regel zonder datum.
  const since = (value: Date) =>
    day(value) === CHANNEL_FROM_START ? (nl ? "vanaf het begin" : "from the start") : `${nl ? "vanaf" : "from"} ${date(value)}`;
  const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  // Een Payconiq-kanaal is een Payconiq-rekening, een SumUp-account of
  // Europabank-terminal een Bancontact-bakje. Een toestel dat intussen hernoemd
  // werd, blijft kiesbaar op het kanaal waar het al stond.
  const deviceOptions = (channel: (typeof channels)[number]) => {
    const method = channel.source === "PAYCONIQ" ? "PAYCONIQ" : "BANCONTACT";
    const names = method === "PAYCONIQ" ? cashConfig.payconiqAccounts : cashConfig.bancontactTerminals;
    const kept = channel.cashMethod === method && channel.cashTerminal && !names.includes(channel.cashTerminal) ? [channel.cashTerminal] : [];
    return [...kept, ...names].map((name) => ({
      value: `${method}|${name}`,
      label: `${method === "PAYCONIQ" ? "Payconiq" : "Bancontact"}: ${name}`,
    }));
  };
  // De rekening van elk kanaal vandaag, zoals in de samenvatting.
  const accountToday = (channel: (typeof channels)[number]) =>
    accountOn(
      channel.accounts.map((entry) => ({ from: day(entry.from), bankAccount: entry.bankAccount })),
      today,
    );
  // SumUp-kanalen die SumUp in één overschrijving uitbetaalt: elk kanaal wijst
  // naar één kanaal dat zelf naar geen ander wijst (zie saveIncomeChannelAction).
  const sumUpChannels = channels.filter((channel) => channel.source === "SUMUP");
  const channelName = (channel: { label: string | null; identifier: string }) => channel.label || channel.identifier;
  const nameOf = new Map(channels.map((channel) => [channel.id, channelName(channel)]));
  const peersOf = payoutGroupPeers(
    sumUpChannels.map((channel) => ({ id: channel.id, payoutWithId: channel.payoutWithId, account: accountToday(channel) })),
  );
  const payoutWithField = (channel: (typeof channels)[number]): PayoutWithField | null => {
    if (channel.source !== "SUMUP") return null;
    const linkedFrom = sumUpChannels.filter((other) => other.payoutWithId === channel.id);
    // Wat ergens naar wijst, kan altijd terug los, ook in een lus die er toch
    // kwam (en dan wijzen er ook andere naar dit kanaal).
    if (linkedFrom.length > 0 && !channel.payoutWithId) return { kind: "linkedFrom", names: linkedFrom.map(channelName) };
    const options = sumUpChannels
      .filter(
        (other) =>
          other.id !== channel.id &&
          (other.id === channel.payoutWithId || (!other.payoutWithId && linkedFrom.length === 0)),
      )
      .map((other) => ({ value: other.id, label: channelName(other) }));
    return options.length > 0 ? { kind: "choose", value: channel.payoutWithId ?? "", options } : null;
  };

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-lg font-semibold">{nl ? "Instellingen online inkomsten" : "Online income settings"}</h2>
      </header>

      <section className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <h2 className="text-lg font-semibold">{nl ? "Kosten" : "Fees"}</h2>
        <div className="mt-1 mb-3 flex max-w-3xl items-start gap-1">
          <p className="text-sm text-vtk-muted">
            {nl
              ? "De boekhoudcode voor de kosten: wat Mollie inhoudt (\"Withheld fees\"), de transactiekosten van SumUp en de commissie van Europabank. Samen vormen ze de regel met de kosten in het kwartaalblad. Staat de code nog niet in de lijst, voeg ze dan eerst toe bij "
              : "The accounting code for the fees: what Mollie withholds (\"Withheld fees\"), the SumUp transaction fees and the Europabank commission. Together they are the line with the fees in the quarter sheet. If the code is not in the list yet, add it under "}
            {canManageCodes ? (
              <Link href={`${base}/admin/boekhoudcodes`} className="underline">
                {nl ? "Boekhoudcodes" : "Accounting codes"}
              </Link>
            ) : nl ? (
              "Boekhoudcodes"
            ) : (
              "Accounting codes"
            )}
            {nl ? "." : " first."}
          </p>
          <InfoTip label={nl ? "Wat \"kosten met een aparte factuur\" doet" : "What \"fees on a separate invoice\" does"}>
            <p>
              {nl
                ? "Vink een bron aan als jullie van haar kosten een aparte factuur krijgen die de boekhouder zelf inboekt. Die kosten blijven dan uit het overzicht en uit de twee Excel-bestanden, anders boekt de boekhouder ze twee keer."
                : "Tick a source when its fees come on a separate invoice that the accountant books. Those fees then stay out of the overview and both Excel files, otherwise the accountant books them twice."}
            </p>
            <p>
              {nl
                ? "In de lijst per uitbetaling tellen ze wel mee: wat op de bank komt, is na de kosten. Bij Mollie is de kolom dan niet meer gelijk aan wat Mollie overschreef, maar aan dat bedrag plus de kosten op de factuur."
                : "In the list per payout they still count: what reaches the bank is after the fees. For Mollie the column then no longer equals what Mollie transferred, but that amount plus the fees on the invoice."}
            </p>
          </InfoTip>
        </div>
        <FeeCodeForm
          {...common}
          action={saveIncomeSettingsAction}
          codes={codes}
          value={config.feeAccountingCodeId}
          separateFeeSources={config.separateFeeSources}
        />
      </section>

      <section className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <h2 className="text-lg font-semibold">{nl ? "Kanalen" : "Channels"}</h2>
        {/* De "i" naast de zin en niet erin: de uitleg heeft zelf alinea's. */}
        <div className="mt-1 flex max-w-3xl items-start gap-1">
          <p className="text-sm text-vtk-muted">
            {nl
              ? "Stel per kanaal de bankrekening in, en eventueel een standaardcode of het toestel van de kassa's."
              : "Set the bank account per channel, and a default code or the cash register device if needed."}
          </p>
          <InfoTip label={nl ? "Hoe rekeningen en standaardcodes werken" : "How accounts and default codes work"}>
            <p>
              {nl
                ? "Elke Payconiq-QR-code, elk SumUp-account, elke Europabank-terminal en elk Mollie-profiel dat in een export voorkwam, staat hier vanzelf."
                : "Every Payconiq QR code, SumUp account, Europabank terminal and Mollie profile that appeared in an export shows up here by itself."}
            </p>
            <p>
              {nl
                ? "De eerste rekening en de eerste standaardcode gelden vanaf het begin, ook voor wat al geüpload werd. Wisselt een toestel later van rekening of van post, voeg dan een regel toe vanaf die dag: wat ervoor binnenkwam, houdt de oude."
                : "The first account and the first default code apply from the start, also to what was uploaded already. If a device later changes account or post, add a row from that day: what came in before keeps the old one."}
            </p>
            <p>
              {nl
                ? "Payconiq betaalt per rekening en per dag uit: alles van de kanalen met dezelfde rekening en hetzelfde sluitingsuur samen, van dat uur tot hetzelfde uur de dag erna. Zo vindt de site een Payconiq-regel op het bankafschrift ook zonder payoutId in de export. Een sticker sluit om 00:00 UTC (02:00 in de Belgische zomer, 01:00 in de winter), de standaard; een webshop zoals het ticketsysteem kan een ander uur hebben, en dat vul je dan in UTC in (12:00 in de Belgische zomer is 10:00 UTC)."
                : "Payconiq pays out per account and per day: everything of the channels with the same account and the same closing time together, from that time to the same time the next day. That is how the site finds a Payconiq line on the bank statement without a payoutId in the export. A sticker closes at 00:00 UTC (02:00 in the Belgian summer, 01:00 in winter), the default; a web shop such as the ticket system can have another time, which you then fill in in UTC (12:00 in the Belgian summer is 10:00 UTC)."}
            </p>
            <p>
              {nl
                ? "Met een standaardcode krijgt wat erop binnenkomt en geen andere regel koppelt die code, in plaats van bij Na te kijken te staan. Gebruikt een andere post het toestel tijdelijk voor één of meer dagen, registreer dat dan onder Uitleningen bij Na te kijken; een blijvende wissel stel je hier in met een startdatum."
                : "With a default code, what comes in on it and no other rule matches gets that code instead of waiting under To review. If another post uses the device temporarily for one or more days, record that under Lendings in To review; for a permanent change, add a start date here."}
            </p>
            <p>
              {nl
                ? "Stort SumUp de verkopen van twee accounts in één overschrijving, kies dan bij het ene account het andere onder \"Samen uitbetaald met\". Elk account houdt zijn eigen rekening, standaardcode en toestel; enkel het afschrift zoekt dan per dag hun som. Dat is nodig voor de SumUp-lijst zonder uitbetalingsnummer."
                : "If SumUp pays the sales of two accounts in one transfer, choose the other account under \"Paid out together with\" on one of them. Each account keeps its own bank account, default code and device; only the statement then looks for their sum per day. This is needed for the SumUp list without payout number."}
            </p>
            <p>
              {nl
                ? "Geef die accounts dezelfde rekening: één overschrijving komt op één rekening. Met twee verschillende vindt het afschrift hun som niet, en een account zonder rekening telt in de aansluiting op geen enkele rekening mee. Een kanaal waar dat niet klopt, meldt hier \"niet dezelfde rekening als\"."
                : "Give those accounts the same bank account: one transfer lands on one account. With two different ones the statement does not find their sum, and an account without one counts on no account in the reconciliation. A channel where that is off says \"not the same account as\" here."}
            </p>
          </InfoTip>
        </div>
        {channels.length === 0 ? (
          <p className="mt-3 text-sm text-vtk-muted">
            {nl ? "Nog geen kanalen: die verschijnen bij de eerste export." : "No channels yet: they appear with the first export."}
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {channels.map((channel) => {
              const account = accountToday(channel);
              const code = channelCodeOn(
                channel.codes.map((entry) => ({ from: day(entry.from), code: entry.accountingCode })),
                today,
              );
              const device = channel.cashMethod && channel.cashTerminal ? `${channel.cashMethod === "PAYCONIQ" ? "Payconiq" : "Bancontact"}: ${channel.cashTerminal}` : null;
              // Met wie SumUp dit kanaal samen stort: de hele groep, ook een
              // kanaal dat naar hetzelfde kanaal wijst als dit.
              const peers = peersOf.get(channel.id);
              const together = (peers?.peers ?? []).map((id) => nameOf.get(id) ?? id);
              const otherAccount = (peers?.otherAccount ?? []).map((id) => nameOf.get(id) ?? id);
              const cutoff =
                channel.source === "PAYCONIQ" && channel.payoutCutoffMinutes !== null ? formatCutoff(channel.payoutCutoffMinutes) : null;
              return (
                <li key={channel.id}>
                  {/* Dicht tot je er iets aan wil doen; open zolang de rekening nog ontbreekt. */}
                  <AdminDisclosure
                    variant="row"
                    defaultOpen={channel.accounts.length === 0}
                    summary={
                      <>
                        <span className="font-medium">{channel.label || channel.identifier}</span>
                        <span className="text-sm text-vtk-muted">
                          {channel.label ? ` (${channel.identifier})` : ""} · {sourceLabel(channel.source, nl)} ·{" "}
                          {channel._count.transactions.toLocaleString(nl ? "nl-BE" : "en-GB")}{" "}
                          {channel._count.transactions === 1
                            ? nl
                              ? "transactie"
                              : "transaction"
                            : nl
                              ? "transacties"
                              : "transactions"}
                        </span>
                        <span className="block text-sm text-vtk-muted">
                          {account ? (
                            <span className="tabular-nums">{account}</span>
                          ) : (
                            <span className="text-vtk-warn">{nl ? "Nog geen rekening" : "No account yet"}</span>
                          )}
                          {channel.source !== "MOLLIE"
                            ? code
                              ? ` · ${nl ? "standaard" : "default"} ${code.code} ${code.name}`
                              : ` · ${nl ? "geen standaardcode" : "no default code"}`
                            : ""}
                          {device ? ` · ${device}` : ""}
                          {together.length ? ` · ${nl ? "samen uitbetaald met" : "paid out together with"} ${together.join(", ")}` : ""}
                          {otherAccount.length ? (
                            <span className="text-vtk-warn">
                              {` · ${nl ? "niet dezelfde rekening als" : "not the same account as"} ${otherAccount.join(", ")}`}
                            </span>
                          ) : null}
                          {cutoff ? ` · ${nl ? "sluit om" : "closes at"} ${cutoff} UTC` : ""}
                        </span>
                      </>
                    }
                  >
                    <div className="space-y-4">
                      <ChannelBasicsForm
                        key={`${channel.label ?? ""}|${channel.accounts.length}|${channel.accounts[0]?.bankAccount ?? ""}|${channel.codes.length}|${channel.codes[0]?.accountingCode?.id ?? ""}|${channel.cashMethod ?? ""}|${channel.cashTerminal ?? ""}|${channel.payoutWithId ?? ""}|${channel.payoutCutoffMinutes ?? ""}`}
                        {...common}
                        action={saveIncomeChannelAction}
                        channelId={channel.id}
                        isMollie={channel.source === "MOLLIE"}
                        editAccount={channel.accounts.length <= 1}
                        editCode={channel.source !== "MOLLIE" && channel.codes.length <= 1}
                        label={channel.label}
                        identifier={channel.identifier}
                        bankAccount={channel.accounts[0]?.bankAccount ?? null}
                        accountingCodeId={channel.codes[0]?.accountingCode?.id ?? null}
                        codes={codes}
                        device={channel.cashMethod && channel.cashTerminal ? `${channel.cashMethod}|${channel.cashTerminal}` : ""}
                        deviceOptions={deviceOptions(channel)}
                        payoutWith={payoutWithField(channel)}
                        payoutCutoff={channel.source === "PAYCONIQ" ? (cutoff ?? "") : undefined}
                      />

                      <details
                        open={
                          channel.accounts.length > 1 ||
                          channel.codes.length > 1 ||
                          channel.accounts.some((entry) => day(entry.from) !== CHANNEL_FROM_START) ||
                          channel.codes.some((entry) => day(entry.from) !== CHANNEL_FROM_START)
                        }
                        className="border-t border-vtk-blue/10 pt-3 text-sm"
                      >
                        <summary className="cursor-pointer text-xs font-medium text-vtk-muted hover:text-vtk-ink">
                          {nl
                            ? "Wisselde dit kanaal vanaf een bepaalde datum van rekening of post?"
                            : "Did this channel change account or post from a specific date?"}
                        </summary>
                        <div className="mt-3 space-y-3">
                          <div className="space-y-1.5">
                            <p className="text-xs font-medium uppercase tracking-wide text-vtk-muted">
                              {nl ? "Rekening per startdatum" : "Account by start date"}
                            </p>
                            {channel.accounts.length > 0 ? (
                              <ul className="text-sm">
                                {channel.accounts.map((entry) => {
                                  const from = day(entry.from);
                                  return (
                                    <li key={from} className="flex items-center gap-3">
                                      <span className="w-32 tabular-nums text-vtk-muted">{since(entry.from)}</span>
                                      <span className="tabular-nums">{entry.bankAccount}</span>
                                      <DeleteIconButton
                                        action={deleteIncomeChannelAccountAction}
                                        fields={{ channelId: channel.id, from }}
                                        label={nl ? "Verwijderen" : "Delete"}
                                        srLabel={nl ? `Rekening ${since(entry.from)} verwijderen` : `Delete account ${since(entry.from)}`}
                                        title={nl ? "Deze rekening verwijderen?" : "Delete this account?"}
                                        description={
                                          nl
                                            ? `${capitalize(since(entry.from))} geldt dan weer de rekening ervoor, of geen. De transacties zelf blijven; enkel het totaal per rekening in het overzicht verandert.`
                                            : `${capitalize(since(entry.from))} the account before it applies again, or none. The transactions stay; only the total per account in the overview changes.`
                                        }
                                        confirmLabel={nl ? "Verwijderen" : "Delete"}
                                        cancelLabel={nl ? "Annuleren" : "Cancel"}
                                        successMessage={nl ? "Rekening verwijderd." : "Account deleted."}
                                        errorMessages={errorMessages}
                                      />
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : null}
                            <ChannelAccountForm
                              {...common}
                              action={addIncomeChannelAccountAction}
                              channelId={channel.id}
                              first={false}
                            />
                          </div>

                          {channel.source !== "MOLLIE" ? (
                            <div className="space-y-1.5">
                              <p className="text-xs font-medium uppercase tracking-wide text-vtk-muted">
                                {nl ? "Standaardcode per startdatum" : "Default code by start date"}
                              </p>
                              {channel.codes.length > 0 ? (
                                <ul className="text-sm">
                                  {channel.codes.map((entry) => {
                                    const from = day(entry.from);
                                    return (
                                      <li key={from} className="flex items-center gap-3">
                                        <span className="w-32 shrink-0 tabular-nums text-vtk-muted">{since(entry.from)}</span>
                                        {entry.accountingCode ? (
                                          <span>
                                            <span className="tabular-nums">{entry.accountingCode.code}</span> {entry.accountingCode.name}
                                          </span>
                                        ) : (
                                          <span className="text-vtk-muted">{nl ? "geen: naar Na te kijken" : "none: to To review"}</span>
                                        )}
                                        <DeleteIconButton
                                          action={deleteIncomeChannelCodeAction}
                                          fields={{ channelId: channel.id, from }}
                                          label={nl ? "Verwijderen" : "Delete"}
                                          srLabel={nl ? `Standaardcode ${since(entry.from)} verwijderen` : `Delete default code ${since(entry.from)}`}
                                          title={nl ? "Deze standaardcode verwijderen?" : "Delete this default code?"}
                                          description={
                                            nl
                                              ? `${capitalize(since(entry.from))} geldt dan weer de standaardcode ervoor, of geen. Transacties die hun code van deze regel kregen, worden opnieuw gekoppeld; wat met de hand toegewezen werd en wat in een afgesloten periode valt, blijft.`
                                              : `${capitalize(since(entry.from))} the default code before it applies again, or none. Transactions that got their code from this row are matched again; manual assignments and closed periods stay.`
                                          }
                                          confirmLabel={nl ? "Verwijderen" : "Delete"}
                                          cancelLabel={nl ? "Annuleren" : "Cancel"}
                                          successMessage={nl ? "Standaardcode verwijderd." : "Default code deleted."}
                                          errorMessages={errorMessages}
                                        />
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : null}
                              <ChannelCodeForm
                                {...common}
                                action={addIncomeChannelCodeAction}
                                channelId={channel.id}
                                codes={codes}
                                first={false}
                              />
                            </div>
                          ) : null}
                        </div>
                      </details>
                    </div>
                  </AdminDisclosure>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <h2 className="text-lg font-semibold">{nl ? "Onthouden teksten" : "Remembered texts"}</h2>
        <p className="mt-1 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "Een tekst die bij Na te kijken onthouden werd, krijgt bij elke volgende export dezelfde code."
            : "A text remembered under To review gets the same code with every later export."}
        </p>
        {rules.length === 0 ? (
          <p className="mt-3 text-sm text-vtk-muted">{nl ? "Nog niets onthouden." : "Nothing remembered yet."}</p>
        ) : (
          <div className="relative mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-vtk-blue/12 text-left text-xs uppercase tracking-wide text-vtk-muted">
                  <th className="py-2 pr-4">{nl ? "Tekst" : "Text"}</th>
                  <th className="py-2 pr-4">{nl ? "Code" : "Code"}</th>
                  <th className="py-2 text-right">
                    <span className="sr-only">{nl ? "Acties" : "Actions"}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className="border-b border-vtk-blue/8 last:border-0">
                    <td className="py-2 pr-4">
                      {rule.text}
                      <span className="block text-xs text-vtk-muted">{sourceLabel(rule.source, nl)}</span>
                    </td>
                    <td className="py-2 pr-4">
                      <span className="tabular-nums">{rule.accountingCode.code}</span> {rule.accountingCode.name}
                    </td>
                    <td className="py-2 text-right">
                      <DeleteIconButton
                        action={deleteIncomeNameRuleAction}
                        fields={{ id: rule.id }}
                        label={nl ? "Vergeten" : "Forget"}
                        srLabel={nl ? `Vergeten: ${rule.text}` : `Forget: ${rule.text}`}
                        title={nl ? "Deze tekst vergeten?" : "Forget this text?"}
                        description={
                          nl
                            ? `Transacties met "${rule.text}" die hun code van deze regel kregen, staan daarna weer bij Na te kijken, behalve in een afgesloten periode. Wat met de hand toegewezen werd, blijft.`
                            : `Transactions with "${rule.text}" that got their code from this rule go back to To review, except in a closed period. Manual assignments stay.`
                        }
                        confirmLabel={nl ? "Vergeten" : "Forget"}
                        cancelLabel={nl ? "Annuleren" : "Cancel"}
                        successMessage={nl ? "Tekst vergeten." : "Text forgotten."}
                        errorMessages={errorMessages}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <h2 className="text-lg font-semibold">{nl ? "Afgesloten periodes" : "Closed periods"}</h2>
        {periods.length === 0 ? (
          <p className="mt-2 text-sm text-vtk-muted">
            {nl ? "Nog geen. Een periode sluit je af in het overzicht." : "None yet. You close a period in the overview."}
          </p>
        ) : (
          <ul className="mt-3 text-sm">
            {periods.map((period) => (
              <li key={period.id} className="flex items-center justify-between gap-3 border-b border-vtk-blue/8 py-2 last:border-0">
                <span>
                  {periodLabel(period.from, period.to, nl)}
                  <span className="text-vtk-muted">
                    {" "}
                    · {period.closedAt.toLocaleDateString(nl ? "nl-BE" : "en-GB", { timeZone: "Europe/Brussels" })}
                    {period.closedByName ? ` · ${period.closedByName}` : ""}
                  </span>
                </span>
                <ConfirmIconButton
                  icon={<UndoIcon />}
                  action={reopenIncomePeriodAction}
                  fields={{ id: period.id }}
                  label={nl ? "Heropenen" : "Reopen"}
                  srLabel={nl ? `Heropenen: ${periodLabel(period.from, period.to, nl)}` : `Reopen: ${periodLabel(period.from, period.to, nl)}`}
                  title={nl ? "Periode heropenen?" : "Reopen this period?"}
                  description={
                    nl
                      ? "Daarna kan een export er weer iets aan toevoegen en kan je opnieuw toewijzen. Wat al bij de boekhouder ligt, verandert niet vanzelf mee: stuur een nieuwe versie."
                      : "After that, an export can add to it again and you can assign again. What the accountant already has does not change by itself: send a new version."
                  }
                  confirmLabel={nl ? "Heropenen" : "Reopen"}
                  cancelLabel={nl ? "Annuleren" : "Cancel"}
                  successMessage={nl ? "Periode heropend." : "Period reopened."}
                  errorMessages={errorMessages}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
