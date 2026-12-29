"use client";

import { useMemo, useState } from "react";
import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { ThemedSelect } from "@/components/ui/ThemedSelect";
import { ExclusiveChoiceGroup } from "@/components/ui/ExclusiveChoiceGroup";
import { APP_GAMES, type AppGameKey } from "@/lib/app-api/contract";
import { GAME_NAMES } from "@/lib/spel/gameNames";
import {
  CALCULATION_GAMES,
  MAX_DAYS,
  MAX_PER_TURN,
  lineupFor,
  liveTurns,
  parseLineup,
  stateOf,
  turnOf,
  turnStart,
  type GameState,
  type SpelLineupConfig,
} from "@/lib/spel/lineup";
import { saveSpelLineupAction } from "../actions";

/**
 * Het formulier van Admin › Website › App › Spelletjes. Rekent al tijdens het
 * kiezen uit wat de app de komende beurten toont, met dezelfde functie als de
 * server (`lineupFor`), zodat wat hier staat ook echt is wat er komt. In een rotatie
 * kies je per beurt zelf andere spelletjes (`turns`, 29 december 2026).
 */
export function SpelLineupForm({
  initial,
  today,
  locale,
}: {
  initial: SpelLineupConfig;
  /** Vandaag in Brussel, `yyyy-mm-dd`. */
  today: string;
  locale: "nl" | "en";
}) {
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const [mode, setMode] = useState(initial.mode);
  const [perTurn, setPerTurn] = useState(String(initial.perTurn));
  const [days, setDays] = useState(String(initial.days));
  const [states, setStates] = useState<Record<AppGameKey, GameState>>(
    () => Object.fromEntries(APP_GAMES.map(({ key }) => [key, stateOf(initial, key)])) as Record<AppGameKey, GameState>,
  );

  const [turns, setTurns] = useState(initial.turns);
  const [shown, setShown] = useState(STEP);

  const config = useMemo(() => parseLineup({ mode, perTurn, days, games: states, turns }), [mode, perTurn, days, states, turns]);
  const preview = useMemo(() => upcoming(config, today, shown), [config, today, shown]);
  const always = APP_GAMES.map(({ key }) => key).filter((key) => states[key] === "always");
  const name = (key: AppGameKey) => GAME_NAMES[key][locale];
  const choices = APP_GAMES.map(({ key }) => key)
    .filter((key) => states[key] === "on")
    .sort((a, b) => name(a).localeCompare(name(b), locale));
  const counts = { off: 0, on: 0, always: 0 };
  for (const state of Object.values(states)) counts[state] += 1;

  const stateLabels: Record<GameState, string> = {
    off: t("Uit", "Off"),
    on: mode === "rotation" ? t("In de rotatie", "In rotation") : t("Aan", "On"),
    always: t("Altijd", "Always"),
  };

  return (
    <SaveForm
      action={saveSpelLineupAction}
      submitLabel={t("Opslaan", "Save")}
      savingLabel={t("Bezig met opslaan", "Saving")}
      savedMessage={t("Opgeslagen. De app toont het bij de volgende keer verversen.", "Saved. The app shows it on its next refresh.")}
      fallbackErrorMessage={t("Opslaan lukte niet.", "Saving failed.")}
      resetOnSuccess={false}
      disableAutoTranslate
      className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-5"
    >
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium">{t("Wat toont de app?", "What does the app show?")}</legend>
        <ExclusiveChoiceGroup
          name="mode"
          value={mode}
          onChange={(value) => setMode(value === "rotation" ? "rotation" : "all")}
          columns={2}
          ariaLabel={t("Wat toont de app?", "What does the app show?")}
          options={[
            {
              value: "all",
              label: t("Alles tegelijk", "Everything at once"),
              description: t(
                "Elk spelletje dat aan staat, met een ranglijst per week.",
                "Every game that is on, with a leaderboard per week.",
              ),
            },
            {
              value: "rotation",
              label: t("Een rotatie", "A rotation"),
              description: t(
                "Enkele spelletjes tegelijk, en na een paar dagen de volgende.",
                "A few games at a time, then the next ones after a few days.",
              ),
            },
          ]}
        />
      </fieldset>

      {mode === "rotation" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="lineup-per-turn">{t("Spelletjes tegelijk", "Games at a time")}</Label>
            <Input
              id="lineup-per-turn"
              name="perTurn"
              type="number"
              min={1}
              max={MAX_PER_TURN}
              value={perTurn}
              onChange={(event) => setPerTurn(event.target.value)}
            />
            <p className="mt-1 text-xs text-zinc-500">
              {t(
                "Zonder de spelletjes die altijd staan. Er zit nooit meer dan een rekenspel in.",
                "Not counting the games that are always shown. Never more than one of them is a maths game.",
              )}
            </p>
          </div>
          <div>
            <Label htmlFor="lineup-days">{t("Wisselen om de zoveel dagen", "Change every so many days")}</Label>
            <Input
              id="lineup-days"
              name="days"
              type="number"
              min={1}
              max={MAX_DAYS}
              value={days}
              onChange={(event) => setDays(event.target.value)}
            />
            <p className="mt-1 text-xs text-zinc-500">
              {t(
                "Om middernacht, en dan begint ook een nieuwe ranglijst. Met 7 wisselt het op maandag, met 1 elke dag.",
                "At midnight, and a new leaderboard starts then too. With 7 it changes on Monday, with 1 every day.",
              )}
            </p>
          </div>
        </div>
      ) : (
        // Bewaar ook de rotatie als ze uit staat, zodat ze terugkomt zoals ze was.
        <>
          <input type="hidden" name="perTurn" value={perTurn} />
          <input type="hidden" name="days" value={days} />
        </>
      )}

      <fieldset>
        <legend className="mb-1 text-sm font-medium">{t("Per spelletje", "Per game")}</legend>
        <p className="mb-3 text-xs text-zinc-500">
          {mode === "rotation"
            ? t(
                `${counts.on} in de rotatie, ${counts.always} altijd, ${counts.off} uit. Een nieuw spelletje staat vanzelf in de rotatie.`,
                `${counts.on} in rotation, ${counts.always} always, ${counts.off} off. A new game joins the rotation by itself.`,
              )
            : t(
                `${counts.on + counts.always} aan, ${counts.off} uit. Een nieuw spelletje staat vanzelf aan.`,
                `${counts.on + counts.always} on, ${counts.off} off. A new game is on by itself.`,
              )}
        </p>
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          {APP_GAMES.map(({ key }) => (
            <li key={key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className={`text-sm ${states[key] === "off" ? "text-zinc-400 line-through" : ""}`}>{name(key)}</span>
              <span className="inline-flex overflow-hidden rounded-full border border-zinc-300 text-xs" role="radiogroup" aria-label={name(key)}>
                {(["off", "on", "always"] as const).map((state) => {
                  // "Altijd" doet enkel iets in een rotatie; zonder rotatie is het gewoon aan.
                  if (state === "always" && mode !== "rotation") return null;
                  const checked = states[key] === state || (state === "on" && mode !== "rotation" && states[key] === "always");
                  return (
                    <label
                      key={state}
                      className={`cursor-pointer px-3 py-1.5 ${checked ? "bg-vtk-navy text-white" : "text-zinc-600 hover:bg-zinc-50"}`}
                    >
                      <input
                        type="radio"
                        className="sr-only"
                        name={`game:${key}`}
                        // Zonder rotatie blijft "altijd" bewaard voor als ze terugkomt.
                        value={state === "on" && states[key] === "always" ? "always" : state}
                        checked={checked}
                        onChange={() => setStates((current) => ({ ...current, [key]: state }))}
                      />
                      {stateLabels[state]}
                    </label>
                  );
                })}
              </span>
            </li>
          ))}
        </ul>
      </fieldset>

      {/* Zonder rotatie valt er niets te kiezen, maar wat je koos, blijft bewaard voor als ze terugkomt. */}
      <input type="hidden" name="turns" value={JSON.stringify(turns)} />
      <section aria-labelledby="lineup-preview" className="rounded-xl bg-zinc-50 p-4">
        <h3 id="lineup-preview" className="text-sm font-semibold">
          {config.mode === "rotation" && preview.length > 1 ? t("De volgende dagen", "The next days") : t("Zo ziet het eruit", "What it looks like")}
        </h3>
        {preview.length === 0 || preview[0].games.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500">
            {t("Alles staat uit: de app toont enkel het weetje en de quiz.", "Everything is off: the app only shows the fact and the quiz.")}
          </p>
        ) : preview.length === 1 ? (
          <p className="mt-2 text-sm">
            <span className="font-medium">{t("Vandaag: ", "Today: ")}</span>
            {preview[0].games.map(name).join(", ")}
          </p>
        ) : (
          <>
            <p className="mt-1 text-xs text-zinc-500">
              {t(
                "De rotatie vult dit in. Kies zelf een ander spelletje waar je wil; de andere dagen veranderen daar niet door. Vergeet niet op te slaan.",
                "The rotation fills this in. Pick another game wherever you like; the other days do not change. Do not forget to save.",
              )}
              {always.length > 0 ? ` ${t("Altijd erbij:", "Always shown too:")} ${always.map(name).join(", ")}.` : ""}
            </p>
            <ol className="mt-3 divide-y divide-zinc-200">
              {preview.map((turn, index) => {
                const own = turn.start in liveTurns(config, today);
                const picked = turn.games.slice(0, config.perTurn);
                const sums = picked.filter((key) => CALCULATION_GAMES.includes(key)).length;
                const label = index === 0 ? t("Vandaag", "Today") : dayLabel(turn.from, locale);
                return (
                  <li key={turn.start} className="py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-sm font-medium first-letter:uppercase">
                        {label}
                        {turn.until > turn.from ? t(` tot en met ${dayLabel(turn.until, locale)}`, ` until ${dayLabel(turn.until, locale)}`) : ""}
                      </span>
                      {own ? (
                        <button
                          type="button"
                          className="text-xs font-medium text-vtk-navy underline underline-offset-2"
                          onClick={() => setTurns((current) => without(current, turn.start))}
                        >
                          {t("Zelf gekozen, terug naar de rotatie", "Your choice, back to the rotation")}
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {picked.map((key, place) => (
                        <ThemedSelect
                          key={place}
                          name={`turn:${turn.start}:${place}`}
                          ariaLabel={`${label}, ${t("spelletje", "game")} ${place + 1}`}
                          value={key}
                          onChange={(value) => {
                            const next = picked.map((game, at) => (at === place ? (value as AppGameKey) : game));
                            setTurns((current) => ({ ...current, [turn.start]: next }));
                          }}
                          options={choices.map((game) => ({ value: game, label: name(game), disabled: game !== key && picked.includes(game) }))}
                        />
                      ))}
                    </div>
                    {sums > 1 ? (
                      <p className="mt-1.5 text-xs text-zinc-500">
                        {t("Dit zijn twee rekenspelletjes of meer; de rotatie zet er hoogstens een.", "These are two or more maths games; the rotation picks one at most.")}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            {shown < MAX_SHOWN ? (
              <button
                type="button"
                className="mt-2 text-sm font-medium text-vtk-navy underline underline-offset-2"
                onClick={() => setShown((current) => Math.min(MAX_SHOWN, current + STEP))}
              >
                {t("Verder vooruit", "Further ahead")}
              </button>
            ) : null}
          </>
        )}
      </section>
    </SaveForm>
  );
}

/** Zoveel beurten staan er meteen, en zoveel komen er telkens bij. */
const STEP = 7;
const MAX_SHOWN = 28;

type Turn = {
  /** De eerste dag die je nog ziet: vandaag, of de eerste van de beurt. */
  from: string;
  /** De eerste dag van de beurt zelf, waaronder een eigen keuze bewaard wordt. */
  start: string;
  until: string;
  games: AppGameKey[];
};

/** De lopende beurt en die daarna; zonder rotatie enkel vandaag. */
function upcoming(config: SpelLineupConfig, today: string, count: number): Turn[] {
  const out: Turn[] = [];
  let date = today;
  while (out.length < count) {
    const lineup = lineupFor(config, date);
    const turn = turnOf(date, config.days);
    out.push({ from: date, start: turnStart(turn, config.days), until: lineup.changesOn ? dayBefore(lineup.changesOn) : date, games: lineup.games });
    if (!lineup.changesOn) break;
    date = lineup.changesOn;
  }
  return out;
}

function dayBefore(date: string): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

function without(turns: SpelLineupConfig["turns"], start: string): SpelLineupConfig["turns"] {
  return Object.fromEntries(Object.entries(turns).filter(([from]) => from !== start));
}

function dayLabel(date: string, locale: "nl" | "en"): string {
  return new Intl.DateTimeFormat(locale === "nl" ? "nl-BE" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
