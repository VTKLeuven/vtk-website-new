"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button, Input, Label, Select, Textarea } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { IconButton } from "@/components/ui/IconButton";
import { CloseIcon } from "@/components/ui/icons";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { useToast } from "@/components/ui/toast";
import type { ResolvedEntry, ResolvedUser } from "@/lib/google/kiesploegMembers";
import { addKiesploegMembersAction, resolveKiesploegMembersAction } from "./actions";

type SearchUser = { id: string; name: string; email: string; rNumber: string | null };

/** Een rij in de lijst "toe te voegen", nog niets bewaard. */
type Pending = {
  key: string;
  /** Leeg zolang een twijfelgeval niet gekozen is. */
  user: ResolvedUser | SearchUser | null;
  options: ResolvedUser[];
  /** De geplakte regel; leeg bij iemand uit de zoekbalk. */
  line: string;
  forwardTo: string;
  postId: string;
  alreadyMember: boolean;
};

/**
 * Leden toevoegen aan een kiesploeg, zo snel als in admin.google.com: zoeken en
 * met Enter de ene na de andere erbij zetten, of een hele lijst plakken uit een
 * rekenblad of formulier (naam, r-nummer, adressen; elke regel een persoon).
 *
 * Niets wordt bewaard voor "Toevoegen": eerst staat iedereen in een lijst op
 * het scherm, met per persoon de post en het privéadres, en een twijfelgeval
 * (twee leden met dezelfde naam) kies je daar. Wie al in de ploeg zit, krijgt
 * enkel wat ingevuld is erbij; zo vul je ook in één keer de privéadressen aan.
 */
export function AddKiesploegMembers({
  nl,
  kiesploegId,
  posts,
  memberIds,
}: {
  nl: boolean;
  kiesploegId: string;
  posts: { id: string; name: string }[];
  /** Wie al in de ploeg zit, om dat bij een zoekresultaat te tonen. */
  memberIds: string[];
}) {
  const t = nl
    ? {
        title: "Leden toevoegen",
        search: "Zoeken op naam, mail of r-nummer",
        searchHelp: "Enter zet het eerste resultaat in de lijst; typ meteen verder voor de volgende.",
        paste: "Of plak een lijst",
        pasteHelp:
          "Eén persoon per regel, rechtstreeks uit een rekenblad of formulier: naam, r-nummer, studentenadres en privéadres, in eender welke volgorde. Een adres dat van niemand op de site is, wordt het privéadres.",
        read: "Lijst lezen",
        reading: "Bezig...",
        defaultPost: "Post voor wie je toevoegt",
        noPost: "(nog geen post)",
        pending: (n: number) => `${n} klaar om toe te voegen`,
        name: "Lid",
        post: "Post",
        forwardTo: "Privéadres",
        choose: "Kies wie bedoeld wordt",
        alreadyMember: "zit al in de ploeg: enkel wat je invult, wordt bijgewerkt",
        notFound: "Niet gevonden op de site",
        notFoundHelp:
          "Deze regels horen bij niemand met een account op de site. Wie nog nooit aanmeldde, moet dat eerst doen (KU Leuven-login); daarna vind je hem hier.",
        dismiss: "Weghalen uit de lijst",
        submit: (n: number) => (n === 1 ? "1 lid toevoegen" : `${n} leden toevoegen`),
        saving: "Bezig met toevoegen...",
        saved: "Toegevoegd.",
        readError: "De lijst kon niet gelezen worden.",
        unresolved: (n: number) =>
          n === 1 ? "1 twijfelgeval wordt overgeslagen tot je kiest." : `${n} twijfelgevallen worden overgeslagen tot je kiest.`,
        nothingFound: "Niemand gevonden.",
      }
    : {
        title: "Add members",
        search: "Search by name, email or r-number",
        searchHelp: "Enter puts the first result in the list; keep typing for the next one.",
        paste: "Or paste a list",
        pasteHelp:
          "One person per line, straight from a spreadsheet or form: name, r-number, student address and private address, in any order. An address that belongs to nobody on the site becomes the private address.",
        read: "Read list",
        reading: "Working...",
        defaultPost: "Post for whoever you add",
        noPost: "(no post yet)",
        pending: (n: number) => `${n} ready to add`,
        name: "Member",
        post: "Post",
        forwardTo: "Private address",
        choose: "Pick who is meant",
        alreadyMember: "already in the team: only what you fill in is updated",
        notFound: "Not found on the site",
        notFoundHelp:
          "These lines match nobody with an account on the site. Whoever never signed in has to do that first (KU Leuven login); then you will find them here.",
        dismiss: "Remove from the list",
        submit: (n: number) => (n === 1 ? "Add 1 member" : `Add ${n} members`),
        saving: "Adding...",
        saved: "Added.",
        readError: "The list could not be read.",
        unresolved: (n: number) =>
          n === 1 ? "1 unclear line is skipped until you pick." : `${n} unclear lines are skipped until you pick.`,
        nothingFound: "Nobody found.",
      };

  const ids = useId();
  const showToast = useToast();
  const members = new Set(memberIds);
  const [defaultPost, setDefaultPost] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [missing, setMissing] = useState<{ key: string; line: string }[]>([]);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchUser[]>([]);
  const [searched, setSearched] = useState(false);
  const counter = useRef(0);
  const nextKey = () => `k${(counter.current += 1)}`;

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const timer = setTimeout(async () => {
      try {
        const resp = await fetch(`/api/users/search?q=${encodeURIComponent(q)}&limit=8`, { cache: "no-store" });
        if (resp.ok) {
          setResults(await resp.json());
          setSearched(true);
        }
      } catch {
        /* stille fout: de gebruiker kan opnieuw typen */
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const inList = (userId: string) => pending.some((p) => p.user?.id === userId);

  const addUser = (user: SearchUser) => {
    if (!inList(user.id)) {
      setPending((rows) => [
        ...rows,
        {
          key: nextKey(),
          user,
          options: [],
          line: "",
          forwardTo: "",
          postId: defaultPost,
          alreadyMember: members.has(user.id),
        },
      ]);
    }
    setQuery("");
    setResults([]);
    setSearched(false);
  };

  const readList = async () => {
    if (!text.trim()) return;
    setReading(true);
    const result = await unsentGuard.run(() => resolveKiesploegMembersAction({ kiesploegId, text }));
    setReading(false);
    if (result === UNSENT) return;
    if (!result.ok) {
      showToast({ message: t.readError, variant: "error", duration: 0 });
      return;
    }
    const found: Pending[] = [];
    const notFound: { key: string; line: string }[] = [];
    const taken = new Set(pending.map((p) => p.user?.id).filter(Boolean));
    for (const entry of result.entries as ResolvedEntry[]) {
      if (entry.status === "notFound") {
        notFound.push({ key: nextKey(), line: entry.line });
        continue;
      }
      if (entry.user && taken.has(entry.user.id)) continue;
      if (entry.user) taken.add(entry.user.id);
      found.push({
        key: nextKey(),
        user: entry.user,
        options: entry.options,
        line: entry.line,
        forwardTo: entry.forwardTo ?? "",
        postId: defaultPost,
        alreadyMember: entry.alreadyMember,
      });
    }
    setPending((rows) => [...rows, ...found]);
    setMissing((rows) => [...rows, ...notFound]);
    setText("");
  };

  const update = (key: string, patch: Partial<Pending>) =>
    setPending((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const remove = (key: string) => setPending((rows) => rows.filter((row) => row.key !== key));

  const ready = pending.filter((p) => p.user);
  const unresolved = pending.length - ready.length;

  return (
    <section
      aria-labelledby={`${ids}-title`}
      className="space-y-4 rounded-xl border border-vtk-blue/12 bg-vtk-blue-soft/30 p-3"
    >
      <h4 id={`${ids}-title`} className="text-sm font-semibold text-vtk-ink">
        {t.title}
      </h4>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="relative">
            <Label htmlFor={`${ids}-search`}>{t.search}</Label>
            <Input
              id={`${ids}-search`}
              value={query}
              autoComplete="off"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={`${ids}-results`}
              aria-describedby={`${ids}-search-help`}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim().length < 2) {
                  setResults([]);
                  setSearched(false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (results[0]) addUser(results[0]);
                }
                if (e.key === "Escape") {
                  setResults([]);
                  setSearched(false);
                }
              }}
            />
            <p id={`${ids}-search-help`} className="mt-1 text-xs text-zinc-500">
              {t.searchHelp}
            </p>
            {searched && query.trim().length >= 2 && (
              <ul
                id={`${ids}-results`}
                role="listbox"
                className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-vtk-blue/15 bg-white text-sm shadow"
              >
                {results.length === 0 && <li className="px-3 py-2 text-zinc-500">{t.nothingFound}</li>}
                {results.map((user, index) => (
                  <li key={user.id} role="option" aria-selected={index === 0}>
                    <button
                      type="button"
                      className={`block w-full px-3 py-2 text-left hover:bg-vtk-blue-soft/50 ${index === 0 ? "bg-vtk-blue-soft/30" : ""}`}
                      onClick={() => addUser(user)}
                    >
                      {user.name}
                      <span className="block text-xs text-zinc-500">
                        {[user.email, user.rNumber].filter(Boolean).join(" · ")}
                        {members.has(user.id) && <> · {nl ? "al in de ploeg" : "already in the team"}</>}
                        {inList(user.id) && <> · {nl ? "al in de lijst" : "already listed"}</>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="max-w-xs">
            <Label htmlFor={`${ids}-default-post`}>{t.defaultPost}</Label>
            <Select id={`${ids}-default-post`} value={defaultPost} onChange={(e) => setDefaultPost(e.target.value)}>
              <option value="">{t.noPost}</option>
              {posts.map((post) => (
                <option key={post.id} value={post.id}>
                  {post.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${ids}-paste`}>{t.paste}</Label>
          <Textarea
            id={`${ids}-paste`}
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={`${ids}-paste-help`}
            placeholder={"r0123456\tJan Peeters\tjan.peeters@gmail.com\nAn Janssens <an.janssens@hotmail.com>"}
            className="font-mono text-xs"
          />
          <p id={`${ids}-paste-help`} className="text-xs text-zinc-500">
            {t.pasteHelp}
          </p>
          <Button type="button" size="sm" variant="ghost" onClick={readList} disabled={reading || !text.trim()}>
            {reading ? t.reading : t.read}
          </Button>
        </div>
      </div>

      {missing.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p className="font-medium">{t.notFound}</p>
          <p className="text-xs">{t.notFoundHelp}</p>
          <ul className="mt-2 space-y-1">
            {missing.map((row) => (
              <li key={row.key} className="flex items-center justify-between gap-2">
                <code className="break-all text-xs">{row.line}</code>
                <IconButton
                  label={t.dismiss}
                  srLabel={`${t.dismiss}: ${row.line}`}
                  onClick={() => setMissing((rows) => rows.filter((r) => r.key !== row.key))}
                >
                  <CloseIcon />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pending.length > 0 && (
        <SaveForm
          action={addKiesploegMembersAction}
          submitLabel={t.submit(ready.length)}
          savingLabel={t.saving}
          savedMessage={t.saved}
          submitDisabled={ready.length === 0}
          errorMessages={
            nl
              ? {
                  NOTHING_SELECTED: "Niets toegevoegd: de lijst is leeg.",
                  INVALID_EMAIL: "Niet toegevoegd: een privéadres is geen geldig mailadres.",
                  FORWARD_OWN_DOMAIN:
                    "Niet toegevoegd: een privéadres staat op het eigen domein. Daar zou de mail in een kring rondgaan.",
                  INVALID_INPUT: "Niet toegevoegd: een lid of post bestaat niet meer; laad de pagina opnieuw.",
                }
              : {
                  NOTHING_SELECTED: "Nothing added: the list is empty.",
                  INVALID_EMAIL: "Not added: a private address is not a valid email address.",
                  FORWARD_OWN_DOMAIN: "Not added: a private address is on our own domain, where mail would go round in circles.",
                  INVALID_INPUT: "Not added: a member or post no longer exists; reload the page.",
                }
          }
          fallbackErrorMessage={nl ? "Toevoegen is mislukt." : "Adding failed."}
          disableAutoTranslate
          resetOnSuccess={false}
          onSuccess={() => setPending([])}
          className="space-y-3"
        >
          <input type="hidden" name="kiesploegId" value={kiesploegId} />
          <p className="text-xs text-zinc-500">
            {t.pending(ready.length)}
            {unresolved > 0 && <> · {t.unresolved(unresolved)}</>}
          </p>
          <div className="relative overflow-x-auto rounded-xl border border-vtk-blue/15 bg-white">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="border-b border-vtk-blue/10 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3 py-2 font-medium">{t.name}</th>
                  <th className="px-3 py-2 font-medium">{t.post}</th>
                  <th className="px-3 py-2 font-medium">{t.forwardTo}</th>
                  <th className="px-3 py-2 font-medium">
                    <span className="sr-only">{t.dismiss}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pending.map((row) => {
                  const label = row.user?.name ?? row.line;
                  return (
                    <tr key={row.key} className="border-b border-vtk-blue/5 align-top last:border-0">
                      <td className="px-3 py-2">
                        {row.user ? (
                          <>
                            <input type="hidden" name="userId" value={row.user.id} />
                            <span className="font-medium text-vtk-ink">{row.user.name}</span>
                            <span className="block text-xs text-zinc-500">
                              {[row.user.email, row.user.rNumber].filter(Boolean).join(" · ")}
                            </span>
                          </>
                        ) : (
                          <>
                            <Label htmlFor={`${ids}-${row.key}-pick`} className="text-xs">
                              {t.choose}
                            </Label>
                            <Select
                              id={`${ids}-${row.key}-pick`}
                              value=""
                              onChange={(e) => {
                                const user = row.options.find((o) => o.id === e.target.value) ?? null;
                                if (user && inList(user.id)) {
                                  remove(row.key);
                                  return;
                                }
                                update(row.key, { user, alreadyMember: user ? members.has(user.id) : false });
                              }}
                            >
                              <option value="">{row.line}</option>
                              {row.options.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.name} ({o.rNumber ?? o.email})
                                </option>
                              ))}
                            </Select>
                          </>
                        )}
                        {row.alreadyMember && <span className="mt-1 block text-xs text-zinc-500">{t.alreadyMember}</span>}
                        {row.line && row.user && (
                          <code className="mt-1 block break-all text-[11px] text-zinc-400">{row.line}</code>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Select
                          aria-label={`${t.post}: ${label}`}
                          name={row.user ? `postId:${row.user.id}` : undefined}
                          value={row.postId}
                          onChange={(e) => update(row.key, { postId: e.target.value })}
                        >
                          <option value="">{t.noPost}</option>
                          {posts.map((post) => (
                            <option key={post.id} value={post.id}>
                              {post.name}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          aria-label={`${t.forwardTo}: ${label}`}
                          type="email"
                          autoComplete="off"
                          name={row.user ? `forwardTo:${row.user.id}` : undefined}
                          value={row.forwardTo}
                          onChange={(e) => update(row.key, { forwardTo: e.target.value })}
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <IconButton label={t.dismiss} srLabel={`${t.dismiss}: ${label}`} onClick={() => remove(row.key)}>
                          <CloseIcon />
                        </IconButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SaveForm>
      )}
    </section>
  );
}
