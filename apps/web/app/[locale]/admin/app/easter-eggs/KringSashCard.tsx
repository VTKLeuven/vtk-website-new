"use client";

import { useId, useState } from "react";
import { Button, Label, Select, Textarea } from "@vtk/ui";
import { UserSearchField, type SearchUser } from "@/app/[locale]/admin/(leden)/leden/UserSearchField";
import { IconButton } from "@/components/ui/IconButton";
import { SaveForm } from "@/components/ui/SaveForm";
import { CloseIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import type { ResolvedUser } from "@/lib/google/kiesploegMembers";
import { resolveSashPeopleAction, setStudyKringSashesAction } from "../actions";
import { RemoveButton } from "./EasterEggForms";

type Person = Pick<SearchUser, "id" | "name" | "email" | "rNumber">;
/** Een rij die nog niet bewaard is; `person` is leeg tot je bij een twijfelgeval kiest. */
type Pending = { line: string; person: Person | null; options: ResolvedUser[] };

/**
 * Eén kring met wie haar lint heeft (28 december 2026). Een kring stuurt een lijst namen, dus je
 * plakt ze hier allemaal tegelijk, of zoekt de ene na de andere; tot dan was het telkens één
 * persoon en één lint. Zoals bij de kiesploeg (`AddKiesploegMembers`) staat eerst op het scherm
 * wie er gevonden is, en bewaart pas de knop eronder.
 */
export function KringSashCard({
  nl,
  sash,
  kring,
  people,
  wearers,
}: {
  nl: boolean;
  /** De sleutel van het lint, zoals `extras.lint_lbk`. */
  sash: string;
  kring: string;
  people: { id: string; name: string; wearing: boolean }[];
  /** Per gebruiker met een kringlint: van welke kring. */
  wearers: Record<string, string>;
}) {
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const id = useId();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [searchKey, setSearchKey] = useState(0);

  const has = new Set(people.map((person) => person.id));
  /** Erbij, zonder wie het lint al heeft of al in de lijst staat. */
  const add = (rows: Pending[]) =>
    setPending((current) => {
      const taken = new Set([...has, ...current.flatMap((row) => (row.person ? [row.person.id] : []))]);
      return [
        ...current,
        ...rows.filter((row) => {
          if (!row.person) return !current.some((entry) => entry.line === row.line);
          if (taken.has(row.person.id)) return false;
          taken.add(row.person.id);
          return true;
        }),
      ];
    });

  const readList = async () => {
    setReading(true);
    const entries = await unsentGuard.run(() => resolveSashPeopleAction(text));
    setReading(false);
    if (entries === UNSENT) return;
    if (!entries) {
      showToast({ message: t("De lijst kon niet gelezen worden.", "The list could not be read."), variant: "error", duration: 0 });
      return;
    }
    add(entries.filter((entry) => entry.status !== "notFound").map(({ line, user, options }) => ({ line, person: user, options })));
    setMissing(entries.filter((entry) => entry.status === "notFound").map((entry) => entry.line));
    setText("");
    const already = entries.filter((entry) => entry.user && has.has(entry.user.id)).length;
    if (already > 0) {
      showToast({
        message: t(`${already} van de lijst ${already === 1 ? "heeft" : "hebben"} dit lint al.`, `${already} from the list already ${already === 1 ? "has" : "have"} this sash.`),
        variant: "info",
      });
    }
  };

  const ready = pending.filter((row) => row.person).length;
  const undecided = pending.length - ready;

  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold">{kring}</h3>
        <span className="text-xs text-zinc-500">
          {people.length === 0 ? t("nog niemand", "nobody yet") : people.length === 1 ? t("1 persoon", "1 person") : t(`${people.length} mensen`, `${people.length} people`)}
        </span>
      </div>

      {people.length > 0 ? (
        <ul className="divide-y divide-zinc-100 text-sm">
          {people.map((person) => (
            <li key={person.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block font-medium">{person.name}</span>
                {person.wearing ? <span className="block text-xs text-zinc-500">{t("draagt het nu", "wears it now")}</span> : null}
              </span>
              <RemoveButton kind="sash" userId={person.id} nl={nl} />
            </li>
          ))}
        </ul>
      ) : null}

      {!open ? (
        <Button type="button" size="sm" variant="ghost" aria-label={t(`Mensen toevoegen aan ${kring}`, `Add people to ${kring}`)} onClick={() => setOpen(true)}>
          {t("Mensen toevoegen", "Add people")}
        </Button>
      ) : (
        <div className="space-y-4 border-t border-zinc-100 pt-4">
          <div className="space-y-2">
            <Label htmlFor={`${id}-paste`}>{t("Plak een lijst namen", "Paste a list of names")}</Label>
            <Textarea
              id={`${id}-paste`}
              rows={4}
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-describedby={`${id}-help`}
              placeholder={"Jan Peeters\nAn Janssens"}
            />
            <p id={`${id}-help`} className="text-xs text-zinc-500">
              {t("Eén persoon per regel, of met komma's ertussen. Een r-nummer of mailadres mag ook.", "One person per line, or separated by commas. An r-number or email address works too.")}
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={() => void readList()} disabled={reading || !text.trim()}>
              {reading ? t("Bezig...", "Working...") : t("Zoek deze mensen", "Find these people")}
            </Button>
          </div>
          <UserSearchField
            key={searchKey}
            label={t("Of zoek iemand", "Or search for someone")}
            selected={null}
            onSelect={(user) => {
              if (!user) return;
              if (has.has(user.id)) showToast({ message: t(`${user.name} heeft dit lint al.`, `${user.name} already has this sash.`), variant: "info" });
              add([{ line: user.name, person: user, options: [] }]);
              setSearchKey((key) => key + 1);
            }}
          />

          {missing.length > 0 ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
              <p className="font-medium">{t("Niet gevonden op de site", "Not found on the site")}</p>
              <p className="text-xs">{t("Wie nog nooit aanmeldde op vtk.be, staat er niet in.", "Whoever never signed in on vtk.be is not listed.")}</p>
              <ul className="mt-1">
                {missing.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {pending.length > 0 ? (
            <SaveForm
              action={setStudyKringSashesAction}
              submitLabel={ready === 1 ? t("1 persoon toevoegen", "Add 1 person") : t(`${ready} mensen toevoegen`, `Add ${ready} people`)}
              savingLabel={t("Bezig...", "Saving...")}
              savedMessage={t(`Toegevoegd bij ${kring}.`, `Added to ${kring}.`)}
              submitDisabled={ready === 0}
              errorMessages={{
                INVALID_USER: t("Iemand uit de lijst bestaat niet meer; laad de pagina opnieuw.", "Someone in the list no longer exists; reload the page."),
                INVALID_SASH: t("Dat lint bestaat niet.", "That sash does not exist."),
                NOTHING_SELECTED: t("De lijst is leeg.", "The list is empty."),
              }}
              fallbackErrorMessage={t("Toevoegen lukte niet.", "Adding failed.")}
              disableAutoTranslate
              resetOnSuccess={false}
              onSuccess={() => {
                setPending((rows) => rows.filter((row) => !row.person));
                // Wie nog te kiezen valt of niet gevonden werd, blijft in beeld.
                if (undecided === 0 && missing.length === 0) setOpen(false);
              }}
              className="space-y-3"
            >
              <input type="hidden" name="key" value={sash} />
              <ul className="divide-y divide-zinc-100 text-sm">
                {pending.map((row, index) => {
                  const other = row.person ? wearers[row.person.id] : undefined;
                  const drop = () => setPending((rows) => rows.filter((entry) => entry !== row));
                  return (
                    <li key={row.person?.id ?? `${row.line}-${index}`} className="flex items-center justify-between gap-3 py-2">
                      {row.person ? (
                        <span className="min-w-0">
                          <input type="hidden" name="userId" value={row.person.id} />
                          <span className="block font-medium">{row.person.name}</span>
                          <span className="block break-words text-xs text-zinc-500">{[row.person.email, row.person.rNumber].filter(Boolean).join(" · ")}</span>
                          {other ? <span className="block text-xs text-amber-800">{t(`Heeft nu het lint van ${other}; dit komt in de plaats.`, `Now has the ${other} sash; this one replaces it.`)}</span> : null}
                        </span>
                      ) : (
                        <span className="min-w-0 flex-1">
                          <Label htmlFor={`${id}-${index}`}>{t(`Wie is ${row.line}?`, `Who is ${row.line}?`)}</Label>
                          <Select
                            id={`${id}-${index}`}
                            value=""
                            onChange={(event) => {
                              const person = row.options.find((option) => option.id === event.target.value);
                              if (!person) return;
                              const double = has.has(person.id) || pending.some((entry) => entry.person?.id === person.id);
                              setPending((rows) => rows.flatMap((entry) => (entry !== row ? [entry] : double ? [] : [{ ...row, person }])));
                            }}
                          >
                            <option value="">{t("Kies", "Choose")}</option>
                            {row.options.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name} ({option.rNumber ?? option.email})
                              </option>
                            ))}
                          </Select>
                        </span>
                      )}
                      <IconButton label={t("Weghalen uit de lijst", "Remove from the list")} srLabel={t(`${row.person?.name ?? row.line} weghalen uit de lijst`, `Remove ${row.person?.name ?? row.line} from the list`)} onClick={drop}>
                        <CloseIcon />
                      </IconButton>
                    </li>
                  );
                })}
              </ul>
              {undecided > 0 ? (
                <p className="text-xs text-zinc-500">
                  {undecided === 1 ? t("1 naam wordt overgeslagen tot je kiest wie het is.", "1 name is skipped until you choose who it is.") : t(`${undecided} namen worden overgeslagen tot je kiest wie het zijn.`, `${undecided} names are skipped until you choose who they are.`)}
                </p>
              ) : null}
            </SaveForm>
          ) : null}
        </div>
      )}
    </div>
  );
}
