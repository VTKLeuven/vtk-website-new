"use client";

import { useMemo, useState } from "react";
import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { ExclusiveChoiceGroup } from "@/components/ui/ExclusiveChoiceGroup";
import { APP_GAMES, type AppGameKey } from "@/lib/app-api/contract";
import { GAME_NAMES } from "@/lib/spel/gameNames";
import {
  MAX_DAYS,
  MAX_PER_TURN,
  lineupFor,
  parseLineup,
  stateOf,
  type GameState,
  type SpelLineupConfig,
} from "@/lib/spel/lineup";
import { saveSpelLineupAction } from "../actions";

/**
 * Het formulier van Admin › Website › App › Spelletjes. Rekent al tijdens het
 * kiezen uit wat de app de komende beurten toont, met dezelfde functie als de
 * server (`lineupFor`), zodat wat hier staat ook echt is wat er komt.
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

  const config = useMemo(() => parseLineup({ mode, perTurn, days, games: states }), [mode, perTurn, days, states]);
  const preview = useMemo(() => upcoming(config, today), [config, today]);
  const name = (key: AppGameKey) => GAME_NAMES[key][locale];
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

      <section aria-labelledby="lineup-preview" className="rounded-xl bg-zinc-50 p-4">
        <h3 id="lineup-preview" className="text-sm font-semibold">
          {t("Zo ziet het eruit", "What it looks like")}
        </h3>
        {preview.length === 0 || preview[0].games.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500">
            {t("Alles staat uit: de app toont enkel het weetje en de quiz.", "Everything is off: the app only shows the fact and the quiz.")}
          </p>
        ) : (
          <ol className="mt-2 space-y-2">
            {preview.map((turn, index) => (
              <li key={turn.from} className="text-sm">
                <span className="font-medium">
                  {index === 0 ? t("Vandaag", "Today") : t(`Vanaf ${dayLabel(turn.from, locale)}`, `From ${dayLabel(turn.from, locale)}`)}
                  {": "}
                </span>
                {turn.games.map(name).join(", ")}
              </li>
            ))}
          </ol>
        )}
      </section>
    </SaveForm>
  );
}

/** Vandaag en de drie beurten daarna; zonder rotatie enkel vandaag. */
function upcoming(config: SpelLineupConfig, today: string): { from: string; games: AppGameKey[] }[] {
  const out: { from: string; games: AppGameKey[] }[] = [];
  let date = today;
  for (let turn = 0; turn < 4; turn += 1) {
    const lineup = lineupFor(config, date);
    out.push({ from: date, games: lineup.games });
    if (!lineup.changesOn) break;
    date = lineup.changesOn;
  }
  return out;
}

function dayLabel(date: string, locale: "nl" | "en"): string {
  return new Intl.DateTimeFormat(locale === "nl" ? "nl-BE" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
