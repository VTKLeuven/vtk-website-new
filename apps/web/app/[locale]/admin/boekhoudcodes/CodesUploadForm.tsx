"use client";

import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { FileField } from "@/components/ui/FileField";
import { SaveForm } from "@/components/ui/SaveForm";
import { accountingCodeKind, ACCOUNTING_CODE_KINDS, type AccountingCodeKind } from "@/lib/accounting/codes";
import type { SaveAction } from "@/lib/saveState";
import type { AccountingCodesPreviewState } from "@/app/actions/accountingCodes";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * De lijst van de penning opladen, als Excel (xlsx) of CSV. Eerst zie je wat er
 * zou gebeuren (nieuw, hernoemd, niet meer in het bestand, fouten); opladen
 * bewaart precies dat. Een code die niet in het bestand staat, blijft altijd
 * staan. Heeft het rekenblad meer tabbladen met codes, dan kies je er een;
 * standaard dat met de meeste codes.
 */
export function CodesUploadForm({
  locale,
  previewAction,
  importAction,
}: {
  locale: "nl" | "en";
  previewAction: (formData: FormData) => Promise<AccountingCodesPreviewState>;
  importAction: SaveAction;
}) {
  const nl = locale === "nl";
  const router = useRouter();
  const sheetId = useId();
  const [preview, setPreview] = useState<AccountingCodesPreviewState>({ status: "idle" });
  const [file, setFile] = useState<File | null>(null);
  const [pending, startTransition] = useTransition();

  const errorMessages: Record<string, string> = nl
    ? {
        NO_FILE: "Kies eerst een bestand.",
        FILE_TOO_LARGE: "Dat bestand is groter dan 1 MB; een lijst met codes is veel kleiner.",
        EMPTY: "Dat bestand heeft geen regels.",
        COLUMNS:
          "Er zijn geen codes herkend. Zet bovenaan de kolommen \"Boekhoudcode\" (of \"Code\") en \"Naam\" (of \"Omschrijving\"), en optioneel \"Subcode\". Of laat het rekeningstelsel zoals het is: een code van zes cijfers met de naam in de cel ernaast, en een subcode van vijf cijfers een kolom verder op de regels eronder.",
        UNREADABLE: "Dat rekenblad kan de site niet openen. Sla het op als Excel-werkmap (.xlsx) of als CSV en probeer opnieuw.",
        SHEET_TOO_LARGE: "Dat rekenblad is te groot voor een lijst met codes: een tabblad loopt verder dan 5000 rijen of 200 kolommen, of er staat veel meer in. Zet de lijst op een eigen tabblad, of upload ze als CSV.",
      }
    : {
        NO_FILE: "Choose a file first.",
        FILE_TOO_LARGE: "That file is larger than 1 MB; a list of codes is much smaller.",
        EMPTY: "That file has no rows.",
        COLUMNS:
          "No codes were recognised. Put the columns \"Boekhoudcode\" (or \"Code\") and \"Naam\" (or \"Omschrijving\") at the top, and optionally \"Subcode\". Or leave the chart of accounts as it is: a six-digit code with its name in the cell beside it, and a five-digit sub code one column further on the rows below.",
        UNREADABLE: "The site cannot open that spreadsheet. Save it as an Excel workbook (.xlsx) or as CSV and try again.",
        SHEET_TOO_LARGE: "That spreadsheet is too large for a list of codes: a sheet runs past 5000 rows or 200 columns, or it holds much more. Put the list on a sheet of its own, or upload it as CSV.",
      };

  function runPreview(chosen: File, sheet: string | null) {
    const form = new FormData();
    form.append("file", chosen);
    if (sheet) form.append("sheet", sheet);
    startTransition(async () => {
      const result = await unsentGuard.run(() => previewAction(form));
      if (result !== UNSENT) setPreview(result);
    });
  }

  function onFiles(files: FileList | null) {
    const chosen = files?.[0] ?? null;
    setFile(chosen);
    if (!chosen) {
      setPreview({ status: "idle" });
      return;
    }
    runPreview(chosen, null);
  }

  const plan = preview.status === "preview" ? preview.plan : null;
  const sheets = preview.status === "preview" ? preview.sheets : [];
  const sheet = preview.status === "preview" ? preview.sheet : null;
  // De nieuwe codes per soort, zoals de lijst hierboven ze toont.
  const createdByKind = plan
    ? ACCOUNTING_CODE_KINDS.map((kind) => ({
        kind,
        codes: plan.create.filter((code) => accountingCodeKind(code.code) === kind),
      })).filter((group) => group.codes.length > 0)
    : [];
  const kindLabel: Record<AccountingCodeKind, string> = nl
    ? { revenue: "opbrengsten", cost: "kosten", other: "overige" }
    : { revenue: "revenue", cost: "costs", other: "other" };
  // Een deel van de lijst zonder nieuwe of hernoemde codes verandert niets: dan valt er niets op te laden.
  const nothingToDo = plan !== null && plan.create.length === 0 && plan.rename.length === 0 && !plan.reorder;

  return (
    <SaveForm
      action={importAction}
      submitLabel={nl ? "Lijst uploaden" : "Upload list"}
      savingLabel={nl ? "Bezig met uploaden..." : "Uploading..."}
      savedMessage={nl ? "Geüpload." : "Uploaded."}
      errorMessages={errorMessages}
      fallbackErrorMessage={nl ? "Uploaden mislukt." : "Upload failed."}
      submitDisabled={pending || !plan || plan.errors.length > 0 || nothingToDo}
      onSuccess={() => {
        setPreview({ status: "idle" });
        setFile(null);
        router.refresh();
      }}
      className="space-y-4"
    >
      <FileField
        name="file"
        accept={`.xlsx,${XLSX_MIME},.csv,text/csv`}
        required
        locale={locale}
        chooseLabel={nl ? "Lijst kiezen" : "Choose list"}
        hint={
          nl
            ? "Het rekenblad van Beheer zoals het is (Excel), of een CSV met de kolommen Boekhoudcode, Subcode (optioneel) en Naam. Opbrengsten en kosten mogen samen in één bestand, ook als twee tabellen naast elkaar."
            : "Beheer's spreadsheet as it is (Excel), or a CSV with the columns Boekhoudcode, Subcode (optional) and Naam. Revenue and costs may share one file, also as two tables side by side."
        }
        onChange={onFiles}
      />

      {sheets.length > 1 ? (
        <div className="max-w-md text-sm">
          <label htmlFor={sheetId} className="mb-1 block text-xs font-medium text-vtk-muted">
            {nl ? "Tabblad" : "Sheet"}
          </label>
          <select
            id={sheetId}
            name="sheet"
            value={sheet ?? ""}
            disabled={pending}
            onChange={(event) => {
              if (file) runPreview(file, event.target.value);
            }}
          >
            {sheets.map((option) => (
              <option key={option.name} value={option.name}>
                {option.name} ({option.codes} {option.codes === 1 ? "code" : "codes"})
              </option>
            ))}
          </select>
        </div>
      ) : sheet ? (
        <input type="hidden" name="sheet" value={sheet} />
      ) : null}

      {pending ? <p className="text-sm text-vtk-muted">{nl ? "Bestand lezen..." : "Reading file..."}</p> : null}

      {preview.status === "error" ? (
        <p className="rounded-xl border border-vtk-danger-line bg-vtk-danger-soft px-4 py-3 text-sm text-vtk-danger" role="alert">
          {errorMessages[preview.code] ?? (nl ? "Dat bestand kan de site niet lezen." : "The site cannot read that file.")}
        </p>
      ) : null}

      {plan && !pending ? (
        <div className="space-y-2 rounded-xl border border-vtk-blue/12 bg-vtk-blue-soft/40 px-4 py-3 text-sm">
          <p className="font-medium">
            {nl
              ? `${plan.create.length} nieuw, ${plan.rename.length} hernoemd, ${plan.unchanged} ongewijzigd.`
              : `${plan.create.length} new, ${plan.rename.length} renamed, ${plan.unchanged} unchanged.`}{" "}
            {plan.reorder
              ? nl
                ? "Het bestand bevat de hele lijst: de volgorde van het register wordt die van het bestand."
                : "The file has the whole list: the register takes the order of the file."
              : nl
                ? "Het bestand bevat niet de hele lijst: de volgorde blijft, en nieuwe codes komen achteraan bij hun hoofdrekening."
                : "The file does not have the whole list: the order stays, and new codes go last under their main account."}
          </p>
          {plan.errors.length > 0 ? (
            <div className="text-vtk-danger" role="alert">
              <p className="font-medium">
                {nl ? "Er wordt niets geüpload tot deze regels kloppen:" : "Nothing is uploaded until these rows are right:"}
              </p>
              <ul className="mt-1 list-disc pl-5">
                {plan.errors.slice(0, 10).map((error) => (
                  <li key={`${error.cell ?? error.line}-${error.message}`}>
                    {error.cell ? `${nl ? "Cel" : "Cell"} ${error.cell}` : `${nl ? "Regel" : "Row"} ${error.line}`}: {error.message}
                  </li>
                ))}
              </ul>
              {plan.errors.length > 10 ? <p>{nl ? `En nog ${plan.errors.length - 10}.` : `And ${plan.errors.length - 10} more.`}</p> : null}
            </div>
          ) : null}
          {createdByKind.map((group) => (
            <details key={group.kind}>
              <summary className="cursor-pointer">
                {nl ? `Nieuwe codes: ${kindLabel[group.kind]}` : `New codes: ${kindLabel[group.kind]}`} ({group.codes.length})
              </summary>
              <ul className="mt-1 columns-2 tabular-nums">
                {group.codes.map((code) => (
                  <li key={code.code}>
                    {code.code} {code.name}
                  </li>
                ))}
              </ul>
            </details>
          ))}
          {plan.rename.length > 0 ? (
            <details>
              <summary className="cursor-pointer">{nl ? "Hernoemd" : "Renamed"}</summary>
              <ul className="mt-1">
                {plan.rename.map((code) => (
                  <li key={code.code}>
                    <span className="tabular-nums">{code.code}</span>: {code.from} {nl ? "wordt" : "becomes"} {code.to}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {plan.missing.length > 0 ? (
            <p className="text-vtk-muted">
              {nl
                ? `${plan.missing.length} codes staan in het register maar niet in het bestand. Die blijven staan; verwijder ze in de lijst hieronder als ze echt weg moeten.`
                : `${plan.missing.length} codes are in the register but not in the file. They stay; delete them in the list below if they really have to go.`}
            </p>
          ) : null}
        </div>
      ) : null}
    </SaveForm>
  );
}
