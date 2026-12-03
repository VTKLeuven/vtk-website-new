import { SPEL_TOPICS, type SpelTopic } from "@/lib/spel/topics";

/** Filter op vakgebied en een zoekveld, als gewoon GET-formulier. */
export function SpelFilter({
  locale,
  topic,
  query,
  count,
  total,
}: {
  locale: "nl" | "en";
  topic: SpelTopic | null;
  query: string;
  count: number;
  total: number;
}) {
  const nl = locale === "nl";
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
      <label className="space-y-1 text-sm">
        <span className="block font-medium">{nl ? "Vakgebied" : "Subject"}</span>
        <select name="onderwerp" defaultValue={topic ?? ""} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm">
          <option value="">{nl ? "Alle" : "All"}</option>
          {(Object.keys(SPEL_TOPICS) as SpelTopic[]).map((key) => (
            <option key={key} value={key}>
              {SPEL_TOPICS[key][locale]}
            </option>
          ))}
        </select>
      </label>
      <label className="min-w-48 flex-1 space-y-1 text-sm">
        <span className="block font-medium">{nl ? "Zoeken" : "Search"}</span>
        <input
          name="q"
          type="search"
          defaultValue={query}
          placeholder={nl ? "Een woord uit de tekst" : "A word from the text"}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
        />
      </label>
      <button type="submit" className="rounded-full bg-vtk-navy px-4 py-2 text-sm font-medium text-white">
        {nl ? "Filteren" : "Filter"}
      </button>
      <p className="w-full text-xs text-zinc-500">
        {nl ? `${count} van ${total}` : `${count} of ${total}`}
      </p>
    </form>
  );
}

export function topicFrom(raw: string | undefined): SpelTopic | null {
  return raw && raw in SPEL_TOPICS ? (raw as SpelTopic) : null;
}

/** Zoekt zonder hoofdletters en accenten: "ether" vindt ook "éther". */
export function matches(query: string, ...texts: string[]): boolean {
  if (!query) return true;
  const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const needle = plain(query.trim());
  return texts.some((text) => plain(text).includes(needle));
}
