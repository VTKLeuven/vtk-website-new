"use client";

import { useId, useState } from "react";
import { Input, Select } from "@vtk/ui";
import { AccountingCodePicker } from "@/components/admin/AccountingCodePicker";
import { SaveForm } from "@/components/ui/SaveForm";
import type { AccountingCodeOption } from "@/lib/accounting/codes";
import type { SaveAction } from "@/lib/saveState";
import { SOURCES_WITH_FEES } from "@/lib/inkomsten/config";
import type { IncomeSourceCode } from "@/lib/inkomsten/parse";
import { sourceLabel } from "../shared";

type Common = { locale: "nl" | "en"; action: SaveAction; errorMessages: Record<string, string> };

function texts(nl: boolean) {
  return {
    saving: nl ? "Bezig met opslaan..." : "Saving...",
    saved: nl ? "Opgeslagen." : "Saved.",
    failed: nl ? "Opslaan mislukt." : "Could not save.",
  };
}

/**
 * De dag waarop een rekening of standaardcode ingaat. De eerste mag leeg
 * blijven, dan geldt ze vanaf het begin: ook voor de maanden die al opgeladen
 * zijn. Een wissel vraagt een dag, anders zou ze stil de eerste vervangen.
 */
function FromField({ nl, first }: { nl: boolean; first: boolean }) {
  return (
    <label className="text-sm">
      <span className="block text-xs text-vtk-muted">
        {first ? (nl ? "Vanaf (leeg: vanaf het begin)" : "From (empty: from the start)") : nl ? "Wisselt vanaf" : "Changes from"}
      </span>
      <Input type="date" name="from" required={!first} className="w-40" />
    </label>
  );
}

/**
 * De code waaronder de kosten van Mollie, SumUp en Europabank vallen, en welke
 * van die bronnen hun kosten op een aparte factuur sturen.
 */
export function FeeCodeForm({
  locale,
  action,
  errorMessages,
  codes,
  value,
  separateFeeSources,
}: Common & { codes: AccountingCodeOption[]; value: string | null; separateFeeSources: readonly IncomeSourceCode[] }) {
  const nl = locale === "nl";
  const t = texts(nl);
  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Opslaan" : "Save"}
      savingLabel={t.saving}
      savedMessage={t.saved}
      errorMessages={errorMessages}
      fallbackErrorMessage={t.failed}
      resetOnSuccess={false}
      className="space-y-3"
    >
      <div className="max-w-md">
        <AccountingCodePicker
          accepts="cost"
          codes={codes}
          name="feeAccountingCodeId"
          defaultValue={value}
          locale={locale}
          noneLabel={nl ? "Nog geen code" : "No code yet"}
        />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-vtk-muted">
          {nl ? "Kosten met een aparte factuur" : "Fees on a separate invoice"}
        </legend>
        <div className="flex flex-wrap gap-x-6 gap-y-1.5">
          {SOURCES_WITH_FEES.map((source) => (
            <label key={source} className="flex min-h-6 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="separateFeeSources"
                value={source}
                defaultChecked={separateFeeSources.includes(source)}
                className="size-4 accent-vtk-ink"
              />
              {sourceLabel(source, nl)}
            </label>
          ))}
        </div>
      </fieldset>
    </SaveForm>
  );
}

/**
 * Met welk ander SumUp-kanaal SumUp dit kanaal in één overschrijving uitbetaalt:
 * een keuze (`choose`), of, wanneer andere kanalen al met dit kanaal samen
 * uitbetaald worden, hun namen (`linkedFrom`); dat pas je bij die kanalen aan.
 */
export type PayoutWithField =
  | { kind: "choose"; value: string; options: Array<{ value: string; label: string }> }
  | { kind: "linkedFrom"; names: string[] };

/**
 * De basisinstellingen van één kanaal in één formulier: rekening, standaardcode,
 * gekoppeld kassatoestel, eigen naam en (SumUp) met welk kanaal het samen
 * uitbetaald wordt, met één Opslaan-knop. Zodra een kanaal meerdere rekeningen
 * of standaardcodes per startdatum heeft, verdwijnt dat veld hier en past
 * Beheer het in de lijst per startdatum eronder aan.
 */
export function ChannelBasicsForm({
  locale,
  action,
  errorMessages,
  channelId,
  isMollie,
  editAccount,
  editCode,
  label,
  identifier,
  bankAccount,
  accountingCodeId,
  codes,
  device,
  deviceOptions,
  payoutWith,
  payoutCutoff,
}: Common & {
  channelId: string;
  isMollie: boolean;
  editAccount: boolean;
  editCode: boolean;
  label: string | null;
  identifier: string;
  bankAccount: string | null;
  accountingCodeId: string | null;
  codes: AccountingCodeOption[];
  device: string;
  deviceOptions: Array<{ value: string; label: string }>;
  payoutWith: PayoutWithField | null;
  /** Enkel bij Payconiq: het sluitingsuur als "10:00" (UTC), of "" voor de standaard. */
  payoutCutoff?: string;
}) {
  const nl = locale === "nl";
  const t = texts(nl);
  const uid = useId();
  const multiNote =
    !editAccount && !editCode && !isMollie
      ? nl
        ? "Bankrekening en standaardcode hebben meerdere startdatums: pas ze hieronder aan."
        : "Bank account and default code have multiple start dates: edit them below."
      : !editAccount
        ? nl
          ? "Bankrekening heeft meerdere startdatums: pas ze hieronder aan."
          : "Bank account has multiple start dates: edit it below."
        : !editCode && !isMollie
          ? nl
            ? "Standaardcode heeft meerdere startdatums: pas ze hieronder aan."
            : "Default code has multiple start dates: edit it below."
          : null;
  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Kanaal opslaan" : "Save channel"}
      submitSize="sm"
      savingLabel={t.saving}
      savedMessage={t.saved}
      errorMessages={errorMessages}
      fallbackErrorMessage={t.failed}
      resetOnSuccess={false}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={channelId} />
      <div className="grid gap-3 sm:grid-cols-2">
        {editAccount ? (
          <label className="text-sm">
            <span className="mb-1 block text-xs font-medium text-vtk-muted">{nl ? "Bankrekening" : "Bank account"}</span>
            <Input
              name="bankAccount"
              required
              defaultValue={bankAccount ?? ""}
              placeholder="BE00 0000 0000 0000"
              className="w-full tabular-nums"
              maxLength={60}
            />
          </label>
        ) : null}
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-vtk-muted">
            {nl ? "Eigen naam (optioneel)" : "Display name (optional)"}
          </span>
          <Input
            name="label"
            defaultValue={label ?? ""}
            placeholder={identifier}
            className="w-full"
            maxLength={80}
          />
        </label>
        {editCode ? (
          <div className="text-sm">
            <label htmlFor={`${uid}-code`} className="mb-1 block text-xs font-medium text-vtk-muted">
              {nl ? "Standaard boekhoudcode" : "Default accounting code"}
            </label>
            <AccountingCodePicker
              accepts="revenue"
              id={`${uid}-code`}
              codes={codes}
              name="accountingCodeId"
              defaultValue={accountingCodeId}
              locale={locale}
              noneLabel={nl ? "Geen (per kassa / na te kijken)" : "None (per register / to review)"}
            />
          </div>
        ) : null}
        {!isMollie ? (
          <div className="text-sm">
            <label htmlFor={`${uid}-device`} className="mb-1 block text-xs font-medium text-vtk-muted">
              {nl ? "Kassatoestel" : "Cash register device"}
            </label>
            <Select id={`${uid}-device`} name="device" defaultValue={device}>
              <option value="">{nl ? "Geen" : "None"}</option>
              {deviceOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {payoutWith?.kind === "choose" ? (
          <div className="text-sm">
            <label htmlFor={`${uid}-payout-with`} className="mb-1 block text-xs font-medium text-vtk-muted">
              {nl ? "Samen uitbetaald met" : "Paid out together with"}
            </label>
            <Select id={`${uid}-payout-with`} name="payoutWithId" defaultValue={payoutWith.value} aria-describedby={`${uid}-payout-with-hint`}>
              <option value="">{nl ? "Geen: een eigen uitbetaling" : "None: a payout of its own"}</option>
              {payoutWith.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <p id={`${uid}-payout-with-hint`} className="mt-1 text-xs text-vtk-muted">
              {nl
                ? "Enkel als SumUp de verkopen van beide accounts in één overschrijving stort: dan zoekt het afschrift hun som."
                : "Only if SumUp pays the sales of both accounts in one transfer: the statement then looks for their sum."}
            </p>
          </div>
        ) : payoutWith?.kind === "linkedFrom" ? (
          <div className="text-sm">
            <p className="mb-1 text-xs font-medium text-vtk-muted">{nl ? "Samen uitbetaald met" : "Paid out together with"}</p>
            <p>{payoutWith.names.join(", ")}</p>
            <p className="mt-1 text-xs text-vtk-muted">
              {payoutWith.names.length > 1
                ? nl
                  ? "Dat pas je aan bij die kanalen."
                  : "You change that on those channels."
                : nl
                  ? "Dat pas je aan bij dat kanaal."
                  : "You change that on that channel."}
            </p>
          </div>
        ) : payoutCutoff !== undefined ? (
          <div className="text-sm">
            <label htmlFor={`${uid}-cutoff`} className="mb-1 block text-xs font-medium text-vtk-muted">
              {nl ? "Sluitingsuur bij Payconiq (UTC)" : "Payconiq closing time (UTC)"}
            </label>
            <Input
              id={`${uid}-cutoff`}
              name="payoutCutoff"
              type="time"
              defaultValue={payoutCutoff}
              className="w-full tabular-nums"
              aria-describedby={`${uid}-cutoff-hint`}
            />
            <p id={`${uid}-cutoff-hint`} className="mt-1 text-xs text-vtk-muted">
              {nl
                ? "Leeg: 00:00 UTC, de standaard van Payconiq. Enkel een webshop heeft soms een ander uur."
                : "Empty: 00:00 UTC, the Payconiq default. Only a web shop sometimes has another time."}
            </p>
          </div>
        ) : null}
      </div>
      {multiNote ? <p className="text-xs text-vtk-muted">{multiNote}</p> : null}
    </SaveForm>
  );
}

/**
 * Een standaardcode voor dit kanaal, vanaf het begin of vanaf een dag, of geen:
 * wat erop binnenkomt en geen andere regel koppelt, krijgt de code die op die
 * dag gold.
 */
export function ChannelCodeForm({
  locale,
  action,
  errorMessages,
  channelId,
  codes,
  first,
}: Common & { channelId: string; codes: AccountingCodeOption[]; first: boolean }) {
  const nl = locale === "nl";
  const t = texts(nl);
  const pickerId = useId();
  const [round, setRound] = useState(0);
  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Code toevoegen" : "Add code"}
      submitVariant="ghost"
      submitSize="sm"
      savingLabel={t.saving}
      savedMessage={nl ? "Code toegevoegd." : "Code added."}
      errorMessages={errorMessages}
      fallbackErrorMessage={t.failed}
      onSuccess={() => setRound((n) => n + 1)}
      className="flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="channelId" value={channelId} />
      <FromField nl={nl} first={first} />
      <div className="w-full max-w-sm text-sm">
        <label htmlFor={pickerId} className="block text-xs text-vtk-muted">
          {nl ? "Standaardcode" : "Default code"}
        </label>
        <AccountingCodePicker
          accepts="revenue"
          key={round}
          id={pickerId}
          codes={codes}
          name="accountingCodeId"
          locale={locale}
          noneLabel={nl ? "Geen: naar Na te kijken" : "None: to To review"}
        />
      </div>
    </SaveForm>
  );
}

/** Op welke rekening dit kanaal stort, en vanaf een dag op een andere. */
export function ChannelAccountForm({ locale, action, errorMessages, channelId, first }: Common & { channelId: string; first: boolean }) {
  const nl = locale === "nl";
  const t = texts(nl);
  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Rekening toevoegen" : "Add account"}
      submitVariant="ghost"
      submitSize="sm"
      savingLabel={t.saving}
      savedMessage={nl ? "Rekening toegevoegd." : "Account added."}
      errorMessages={errorMessages}
      fallbackErrorMessage={t.failed}
      className="flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="channelId" value={channelId} />
      <FromField nl={nl} first={first} />
      <label className="text-sm">
        <span className="block text-xs text-vtk-muted">{nl ? "Rekening" : "Account"}</span>
        <Input name="bankAccount" required placeholder="BE00 0000 0000 0000" className="w-56" maxLength={60} />
      </label>
    </SaveForm>
  );
}
