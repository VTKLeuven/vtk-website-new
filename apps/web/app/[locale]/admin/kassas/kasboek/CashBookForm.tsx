"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button, Input, Label, Textarea } from "@vtk/ui";
import { AccountingCodePicker } from "@/components/admin/AccountingCodePicker";
import { SaveForm } from "@/components/ui/SaveForm";
import type { AccountingCodeOption } from "@/lib/accounting/codes";
import type { SaveAction } from "@/lib/saveState";
import {
  CASH_BOOK_KINDS,
  cashBookCodeAccepts,
  cashBookKindLabel,
  needsAccountingCode,
  needsInvoice,
  type CashBookKind,
} from "@/lib/kassas/cashBook";
import { ReceiptField } from "../../rekeningen/ReceiptField";

export type CashBookFormValues = {
  /** Leeg bij een nieuwe regel. */
  id?: string;
  kind: CashBookKind;
  /** "YYYY-MM-DD". */
  date: string;
  /** Zoals in het veld, bv. "125,50". */
  amount: string;
  description: string;
  note: string;
  /** De boekhoudcode (CODERING); leeg = nog geen. */
  accountingCodeId: string | null;
  /** De factuur die er nu aan hangt, bij aanpassen. */
  invoice?: { key: string; name: string; mime: string; size: number; previewUrl: string };
};

/**
 * Eén regel in het kasboek van Beheer. De soort kies je met de knop die het
 * formulier opende (nieuw) of in het formulier zelf (aanpassen). Bij een
 * aankoop is de factuur verplicht en bij een ontvangst het bewijs, en dat zegt
 * het veld ook; enkel zo'n regel krijgt een stuknummer. De boekhoudcode is de
 * CODERING in de Excel voor de boekhouders: verplicht bij een aankoop of
 * ontvangst, en bij een afhaling of storting niet gevraagd.
 */
export function CashBookForm({
  locale,
  action,
  values,
  codes,
  maxDate,
  errorMessages,
  kindEditable = false,
  onCancel,
  onSaved,
}: {
  locale: "nl" | "en";
  action: SaveAction;
  values: CashBookFormValues;
  codes: AccountingCodeOption[];
  maxDate: string;
  errorMessages: Record<string, string>;
  /** Mag de soort hier nog veranderen? Bij aanpassen wel. */
  kindEditable?: boolean;
  onCancel?: () => void;
  onSaved?: () => void;
}) {
  const nl = locale === "nl";
  const uid = useId();
  const router = useRouter();
  const isEdit = Boolean(values.id);
  const [kind, setKind] = useState<CashBookKind>(values.kind);
  const invoiceRequired = needsInvoice(kind);
  const codeRequired = needsAccountingCode(kind);

  const descriptionHint = {
    DEPOSIT: nl ? "Bv. de opbrengst van de kassa's van de cantus" : "E.g. the takings of the cantus registers",
    WITHDRAWAL: nl ? "Bv. wisselgeld voor de onthaaldagen" : "E.g. change for the welcome days",
    PURCHASE: nl ? "Wat je kocht en waar" : "What you bought and where",
    RECEIPT: nl ? "Wat je ontving en van wie, bv. statiegeld voor leeggoed" : "What you received and from whom, e.g. deposit on empties",
  }[kind];
  // Bij een ontvangst is er geen factuur maar een bewijs: een ticket, een
  // ontvangstbewijs of een foto. Zelfde veld, zelfde kolommen.
  const proof = kind === "RECEIPT";

  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Opslaan" : "Save"}
      savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
      savedMessage={
        nl ? `${cashBookKindLabel(kind, true)} opgeslagen.` : `${cashBookKindLabel(kind, false)} saved.`
      }
      errorMessages={errorMessages}
      fallbackErrorMessage={nl ? "Opslaan mislukt." : "Could not save."}
      resetOnSuccess={!isEdit}
      onSuccess={() => {
        router.refresh();
        onSaved?.();
      }}
      footer={({ submitButton }) => (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {nl ? "Annuleren" : "Cancel"}
            </Button>
          )}
          {submitButton}
        </div>
      )}
      className="space-y-4"
    >
      {values.id && <input type="hidden" name="id" value={values.id} />}
      {!kindEditable && <input type="hidden" name="kind" value={kind} />}

      <div className="flex flex-wrap gap-4">
        {kindEditable && (
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium text-vtk-ink">{nl ? "Soort" : "Kind"}</legend>
            <div className="flex flex-wrap gap-3 pt-2 text-sm">
              {CASH_BOOK_KINDS.map((option) => (
                <label key={option} className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    name="kind"
                    value={option}
                    checked={kind === option}
                    onChange={() => setKind(option)}
                  />
                  {cashBookKindLabel(option, nl)}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="w-44">
          <Label htmlFor={`${uid}-date`}>{nl ? "Datum" : "Date"}</Label>
          <Input id={`${uid}-date`} name="date" type="date" required max={maxDate} defaultValue={values.date} />
        </div>
        <div className="w-40">
          <Label htmlFor={`${uid}-amount`}>{nl ? "Bedrag" : "Amount"}</Label>
          <Input
            id={`${uid}-amount`}
            name="amount"
            inputMode="decimal"
            autoComplete="off"
            required
            placeholder="0,00"
            defaultValue={values.amount}
            className="text-right tabular-nums"
          />
        </div>
        <div className="min-w-[220px] flex-1">
          <Label htmlFor={`${uid}-description`}>{nl ? "Omschrijving" : "Description"}</Label>
          <Input
            id={`${uid}-description`}
            name="description"
            required
            maxLength={200}
            placeholder={descriptionHint}
            defaultValue={values.description}
          />
        </div>
      </div>

      {(invoiceRequired || values.invoice) && (
        <ReceiptField
          // Een andere soort kiezen mag het gekozen bestand niet weggooien, dus
          // de sleutel hangt enkel aan de regel.
          key={values.id ?? "new"}
          locale={locale}
          existing={values.invoice}
          uploadUrl="/api/admin/kassas/kasboek/upload"
          label={proof ? (nl ? "Bewijs" : "Proof") : nl ? "Factuur" : "Invoice"}
          required={invoiceRequired}
          hint={
            proof
              ? nl
                ? "Foto of PDF van het bewijs, bv. het ticket van de leeggoedautomaat of een ontvangstbewijs. Bij een ontvangst is dat verplicht: zonder bewijs kan de boekhouder niet nagaan waar het cash vandaan kwam."
                : "Photo or PDF of the proof, e.g. the ticket from the bottle return machine or a receipt. It is required for a receipt: without it the accountant cannot tell where the cash came from."
              : nl
                ? "Foto of PDF van de factuur. Bij een aankoop met cash is die verplicht: zonder factuur kan de boekhouder de uitgave niet verantwoorden."
                : "Photo or PDF of the invoice. For a cash purchase it is required: without it the accountant cannot justify the expense."
          }
        />
      )}

      {/* Een afhaling of storting heeft geen code: het geld verhuist enkel
          tussen de bank en de kas. Het veld verdwijnt dan, en de server bewaart
          er ook geen. */}
      {codeRequired && (
        <div className="max-w-md">
          <Label htmlFor={`${uid}-code`}>{nl ? "Boekhoudcode" : "Accounting code"}</Label>
          <AccountingCodePicker
            accepts={cashBookCodeAccepts(kind)}
            id={`${uid}-code`}
            codes={codes}
            name="accountingCodeId"
            defaultValue={values.accountingCodeId}
            locale={locale}
            required
          />
          <p className="mt-1 text-xs text-vtk-muted">
            {nl
              ? "De CODERING in het kasboek voor de boekhouders. Een aankoop krijgt een kostencode (6), een ontvangst een opbrengst- of kostencode; een afhaling of storting heeft er geen."
              : "The CODERING in the cash book for the accountants. A purchase gets a cost code (6), a receipt a revenue or cost code; a withdrawal or deposit has none."}
          </p>
        </div>
      )}

      <div>
        <Label htmlFor={`${uid}-note`}>{nl ? "Opmerking (optioneel)" : "Note (optional)"}</Label>
        <Textarea id={`${uid}-note`} name="note" rows={2} maxLength={2000} defaultValue={values.note} />
      </div>
    </SaveForm>
  );
}
