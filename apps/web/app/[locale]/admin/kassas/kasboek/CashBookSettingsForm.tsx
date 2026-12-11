"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { Input, Label } from "@vtk/ui";
import { AccountingCodePicker } from "@/components/admin/AccountingCodePicker";
import { SaveForm } from "@/components/ui/SaveForm";
import type { AccountingCodeOption } from "@/lib/accounting/codes";
import type { SaveAction } from "@/lib/saveState";
import { amountInputValue } from "@/lib/kassas/kassa";
import { formatEuro } from "@/lib/rekeningen/expenses";
import type { CashBookConfig } from "@/lib/kassas/cashBook";

/**
 * Waar het kasboek begint (de dag, wat er toen in de kas zat en eventueel het
 * eerste stuknummer) en met welke code de opbrengst van elke vaste kassa erin
 * komt. Apart van de instellingen
 * van de kassa's: die bewaren hun hele waarde in één keer.
 */
export function CashBookSettingsForm({
  locale,
  action,
  config,
  posts,
  codes,
  bookValues,
  nextPiece,
  today,
  errorMessages,
}: {
  locale: "nl" | "en";
  action: SaveAction;
  config: CashBookConfig;
  posts: { id: string; name: string }[];
  codes: AccountingCodeOption[];
  /** Per vaste kassa wat ze op de opgeslagen startdag volgens haar tellingen bevat. */
  bookValues: { name: string; cents: number }[];
  /** Het nummer van de volgende nieuwe regel in het boekjaar van de opgeslagen startdag. */
  nextPiece: { yearLabel: string; number: number } | null;
  /** "YYYY-MM-DD" van vandaag in Brussel: de startdag ligt niet later. */
  today: string;
  errorMessages: Record<string, string>;
}) {
  const nl = locale === "nl";
  const router = useRouter();
  // Het eerste stuknummer is een eenmalige opdracht: na het opslaan is het veld
  // weer leeg, anders gaat het bij de volgende keer opslaan opnieuw mee.
  const firstPieceRef = useRef<HTMLInputElement>(null);

  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Kasboek opslaan" : "Save cash book"}
      savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
      savedMessage={nl ? "Kasboek opgeslagen." : "Cash book saved."}
      errorMessages={errorMessages}
      fallbackErrorMessage={nl ? "Opslaan mislukt." : "Could not save."}
      resetOnSuccess={false}
      onSuccess={() => {
        if (firstPieceRef.current) firstPieceRef.current.value = "";
        router.refresh();
      }}
      className="space-y-6"
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="cashBookStart">{nl ? "Startdag" : "Start date"}</Label>
          <Input
            id="cashBookStart"
            name="startDate"
            type="date"
            max={today}
            aria-describedby="cashBookStartHint"
            defaultValue={config.startDate ?? ""}
          />
        </div>
        <div>
          <Label htmlFor="cashBookOpening">{nl ? "Beginsaldo" : "Opening balance"}</Label>
          <Input
            id="cashBookOpening"
            name="opening"
            inputMode="decimal"
            aria-describedby="cashBookStartHint"
            defaultValue={config.startDate ? amountInputValue(config.openingCents) : ""}
            className="tabular-nums"
          />
        </div>
        <div>
          <Label htmlFor="cashBookFirstPiece">{nl ? "Eerste stuknummer (optioneel)" : "First piece number (optional)"}</Label>
          <Input
            ref={firstPieceRef}
            id="cashBookFirstPiece"
            name="firstPiece"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            aria-describedby="cashBookFirstPieceHint"
            className="tabular-nums"
          />
        </div>
      </div>
      <div id="cashBookFirstPieceHint" className="-mt-3 max-w-3xl space-y-1 text-xs text-vtk-muted">
        <p>
          {nl
            ? "Begint het kasboek van de site midden in een jaar, dan gaf het oude rekenblad al stuknummers uit. Vul hier eenmalig het nummer in dat de volgende nieuwe regel van het boekjaar van de startdag (augustus tot juli) krijgt, bv. het nummer na het laatste uit het rekenblad. Een regel die al een nummer heeft, houdt het. Het veld wordt niet bewaard en is na het opslaan weer leeg. Lager dan wat al uitgegeven is, kan niet: een nummer gaat nooit twee keer naar de boekhouders."
            : "If the site's cash book starts in the middle of a year, the old spreadsheet already gave out piece numbers. Enter once the number the next new line of the start date's financial year (August to July) gets, e.g. the number after the last one in the spreadsheet. A line that already has a number keeps it. The field is not stored and is empty again after saving. Lower than what was already given out is not possible: a number never goes to the accountants twice."}
        </p>
        {nextPiece && (
          <p>
            {nl
              ? `De volgende nieuwe regel van ${nextPiece.yearLabel} krijgt stuk ${nextPiece.number}.`
              : `The next new line of ${nextPiece.yearLabel} gets piece ${nextPiece.number}.`}
          </p>
        )}
      </div>
      <div id="cashBookStartHint" className="-mt-3 max-w-3xl space-y-1 text-xs text-vtk-muted">
        <p>
          {nl
            ? "Al het cash van VTK op de ochtend van de startdag: de kluis, wat er uitgeleend is aan een kassa (het wisselgeld, en bij een kassa van voor de startdag die nog niet terug is ook wat erin zit), en per vaste kassa wat er volgens haar tellingen in zit. Dat laatste is wat er bij haar laatste telling in zat, plus wat Beheer sindsdien meegaf en min wat de post sindsdien afgaf; niet wat er die ochtend echt in zit, want de eerste telling na de startdag zet de winst sinds die laatste telling zelf in het kasboek."
            : "All of VTK's cash on the morning of the start date: the safe, what is lent out to a register (the change, and for a register from before the start date that is not back yet, also what is in it), and per permanent register what its counts say is in it. That is what was in it at its last count, plus what Administration handed out since and minus what the post handed in since; not what is really in it that morning, because the first count after the start date puts the profit since that last count in the cash book itself."}
        </p>
        {bookValues.length > 0 && config.startDate && (
          <p>
            {nl ? "Volgens de tellingen op " : "According to the counts on "}
            {config.startDate.split("-").reverse().join("/")}:{" "}
            {bookValues.map((post) => `${post.name} ${formatEuro(post.cents, locale)}`).join(", ")}.
          </p>
        )}
        <p>
          {nl
            ? "Vanaf die dag telt het kasboek verder; wat ervoor ligt, ook een kassa, staat er niet in en gaat niet mee in de Excel."
            : "From that day on the cash book counts on; anything before it, a register included, is left out and not in the Excel."}
        </p>
      </div>

      {posts.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-vtk-ink">
            {nl ? "Code per vaste kassa" : "Code per permanent register"}
          </legend>
          <p className="max-w-3xl text-xs text-vtk-muted">
            {nl
              ? "Bij elke telling komt de opbrengst van een vaste kassa in het kasboek, ook wanneer het geld bij de post blijft. Een kassa voor een activiteit krijgt haar code op haar eigen pagina."
              : "At every count the takings of a permanent register go into the cash book, also when the money stays with the post. A register for an activity gets its code on its own page."}
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            {posts.map((post) => (
              <div key={post.id}>
                <Label htmlFor={`permanentCode_${post.id}`}>{post.name}</Label>
                <AccountingCodePicker
                  accepts="revenue"
                  id={`permanentCode_${post.id}`}
                  name={`permanentCode_${post.id}`}
                  codes={codes}
                  defaultValue={config.permanentCodes[post.id] ?? null}
                  noneLabel={nl ? "Nog geen code" : "No code yet"}
                  locale={locale}
                />
              </div>
            ))}
          </div>
        </fieldset>
      )}
    </SaveForm>
  );
}
