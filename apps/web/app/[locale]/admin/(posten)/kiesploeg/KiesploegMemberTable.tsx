"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input, Label, Select } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { DeleteButton } from "@/components/ui/DeleteIconButton";
import {
  removeKiesploegMemberAction,
  restoreKiesploegAccountAction,
  saveKiesploegMemberAction,
} from "./actions";
import type { KiesploegFunctionCode, KiesploegRow } from "./KiesploegAdmin";

/**
 * De leden van een kiesploeg als compacte tabel: één regel per persoon met
 * naam, post, account en status, en de velden pas na een klik op de regel.
 *
 * Een ploeg telt tegen de verkiezingen 90 tot 100 mensen. Als lijst van
 * kaarten met elk vier velden open was dat een muur van formulieren waarin je
 * niemand terugvond; nu zoek je op naam of adres en filter je op post of op wat
 * nog moet gebeuren (geen account, geen privéadres). Er staat telkens één lid
 * open, zoals bij `AdminDisclosure`: twee open formulieren in een lange lijst
 * verlies je uit het oog.
 */

type Member = KiesploegRow["members"][number];
type AccountState = NonNullable<Member["accountState"]>;

export type MemberTableLabels = {
  functions: Record<KiesploegFunctionCode, string>;
  states: Record<AccountState, string>;
  noAccount: string;
  noForward: string;
  noPostThen: (year: number) => string;
  alias: string;
  aliasRemoved: string;
  save: string;
  saving: string;
  saved: string;
  post: string;
  noPost: string;
  function: string;
  noFunction: string;
  role: string;
  member: string;
  lead: string;
  forwardTo: string;
  account: string;
  restore: string;
  restoring: string;
  restored: string;
  restoreTitle: string;
  restoreDescription: (name: string) => string;
  remove: string;
  cancel: string;
  removeMemberTitle: string;
  removeMemberDescription: (name: string) => string;
  removed: string;
  transitionTitle: string;
};

const FUNCTIONS: KiesploegFunctionCode[] = ["PRAESES", "VICE", "SECRETARIS", "BEHEER"];

/** Wat de statusfilter kan tonen. "todo" = alles waar nog iets aan moet gebeuren. */
type StatusFilter = "all" | "todo" | "noAccount" | "noForward" | AccountState;

/** Waar moet nog iets gebeuren bij dit lid? Leeg = niets. */
function todoOf(member: Member): ("noAccount" | "noForward" | "suspended")[] {
  const out: ("noAccount" | "noForward" | "suspended")[] = [];
  if (!member.googleEmail) out.push("noAccount");
  if (member.accountState === "NO_GMAIL" && !member.forwardTo) out.push("noForward");
  if (member.accountState === "SUSPENDED") out.push("suspended");
  return out;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function KiesploegMemberTable({
  nl,
  row,
  t,
  errorMessages,
}: {
  nl: boolean;
  row: KiesploegRow;
  t: MemberTableLabels;
  errorMessages: Record<string, string>;
}) {
  const [query, setQuery] = useState("");
  const [postFilter, setPostFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const postName = useMemo(() => new Map(row.posts.map((p) => [p.id, p.name])), [row.posts]);

  const counts = useMemo(() => {
    const c = { todo: 0, noAccount: 0, noForward: 0 } as Record<string, number>;
    for (const m of row.members) {
      const todo = todoOf(m);
      if (todo.length) c.todo += 1;
      if (todo.includes("noAccount")) c.noAccount += 1;
      if (todo.includes("noForward")) c.noForward += 1;
      if (m.accountState) c[m.accountState] = (c[m.accountState] ?? 0) + 1;
    }
    return c;
  }, [row.members]);

  const visible = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return row.members
      .filter((m) => {
        if (postFilter === "none" ? m.postId !== null : postFilter !== "all" && m.postId !== postFilter) {
          return false;
        }
        const todo = todoOf(m);
        if (statusFilter === "todo" && todo.length === 0) return false;
        if ((statusFilter === "noAccount" || statusFilter === "noForward") && !todo.includes(statusFilter)) {
          return false;
        }
        if (
          statusFilter !== "all" &&
          statusFilter !== "todo" &&
          statusFilter !== "noAccount" &&
          statusFilter !== "noForward" &&
          m.accountState !== statusFilter
        ) {
          return false;
        }
        if (words.length === 0) return true;
        const haystack = fold(
          [m.name, m.googleEmail, m.forwardTo, m.postId ? postName.get(m.postId) : "", m.function ? t.functions[m.function] : ""]
            .filter(Boolean)
            .join(" "),
        );
        return words.every((w) => haystack.includes(w));
      })
      .sort((a, b) => a.name.localeCompare(b.name, nl ? "nl-BE" : "en"));
  }, [row.members, query, postFilter, statusFilter, postName, t.functions, nl]);

  const L = nl
    ? {
        search: "Zoek op naam, adres of post",
        searchLabel: "Leden zoeken",
        allPosts: "Alle posten",
        withoutPost: "Zonder post",
        allStates: "Alle statussen",
        todo: "Nog iets te doen",
        noAccount: "Geen account",
        noForward: "Geen privéadres",
        name: "Naam",
        status: "Status",
        shown: (n: number, total: number) => (n === total ? `${total} leden` : `${n} van ${total} leden`),
        none: "Niemand past bij deze zoekopdracht.",
        clear: "Filters wissen",
        open: (name: string) => `Details van ${name}`,
        statusLabel: "Status",
      }
    : {
        search: "Search by name, address or post",
        searchLabel: "Search members",
        allPosts: "All posts",
        withoutPost: "Without a post",
        allStates: "All states",
        todo: "Something left to do",
        noAccount: "No account",
        noForward: "No private address",
        name: "Name",
        status: "Status",
        shown: (n: number, total: number) => (n === total ? `${total} members` : `${n} of ${total} members`),
        none: "Nobody matches this search.",
        clear: "Clear filters",
        open: (name: string) => `Details of ${name}`,
        statusLabel: "Status",
      };

  if (row.members.length === 0) return null;

  const filtered = query !== "" || postFilter !== "all" || statusFilter !== "all";
  const stateOptions = (Object.keys(t.states) as AccountState[]).filter((s) => counts[s]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <Label htmlFor={`kp-search-${row.id}`} className="sr-only">
            {L.searchLabel}
          </Label>
          <Input
            id={`kp-search-${row.id}`}
            type="search"
            autoComplete="off"
            placeholder={L.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="w-44">
          <Label htmlFor={`kp-post-${row.id}`} className="sr-only">
            {t.post}
          </Label>
          <Select id={`kp-post-${row.id}`} value={postFilter} onChange={(event) => setPostFilter(event.target.value)}>
            <option value="all">{L.allPosts}</option>
            {row.posts.map((post) => (
              <option key={post.id} value={post.id}>
                {post.name}
              </option>
            ))}
            <option value="none">{L.withoutPost}</option>
          </Select>
        </div>
        <div className="w-52">
          <Label htmlFor={`kp-status-${row.id}`} className="sr-only">
            {L.statusLabel}
          </Label>
          <Select
            id={`kp-status-${row.id}`}
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
          >
            <option value="all">{L.allStates}</option>
            <option value="todo">
              {L.todo} ({counts.todo})
            </option>
            <option value="noAccount">
              {L.noAccount} ({counts.noAccount})
            </option>
            <option value="noForward">
              {L.noForward} ({counts.noForward})
            </option>
            {stateOptions.map((state) => (
              <option key={state} value={state}>
                {t.states[state]} ({counts[state]})
              </option>
            ))}
          </Select>
        </div>
      </div>

      <p className="text-xs text-zinc-500" aria-live="polite">
        {L.shown(visible.length, row.members.length)}
        {filtered && (
          <>
            {" · "}
            <button
              type="button"
              className="underline underline-offset-2 hover:text-vtk-ink"
              onClick={() => {
                setQuery("");
                setPostFilter("all");
                setStatusFilter("all");
              }}
            >
              {L.clear}
            </button>
          </>
        )}
      </p>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-vtk-blue/20 px-4 py-6 text-center text-sm text-zinc-500">
          {L.none}
        </p>
      ) : (
        <div
          className="relative overflow-x-auto rounded-2xl border border-vtk-blue/15 bg-white"
          // Dichter dan een gewone beheertabel: hier staan tot honderd mensen.
          style={{ ["--admin-cell-y" as string]: "7px", ["--admin-th-y" as string]: "9px" }}
        >
          <table className="w-full text-sm">
            <thead className="border-b border-vtk-blue/10 text-left text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 py-2 font-medium">{L.name}</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">{t.post}</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">{t.account}</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">{L.status}</th>
                <th className="w-8 px-2 py-2">
                  <span className="sr-only">{L.open("")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((member) => {
                const open = openId === member.id;
                const todo = todoOf(member);
                const detailId = `kp-member-${member.id}`;
                return (
                  <Fragment key={member.id}>
                    <tr
                      className={`cursor-pointer border-b border-vtk-blue/5 align-top last:border-0 hover:bg-vtk-blue-soft/40 ${open ? "bg-vtk-blue-soft/40" : ""}`}
                      onClick={() => setOpenId(open ? null : member.id)}
                    >
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          className="text-left font-medium text-vtk-ink"
                          aria-expanded={open}
                          aria-controls={detailId}
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenId(open ? null : member.id);
                          }}
                        >
                          {member.name}
                        </button>
                        {member.function && (
                          <span className="ml-2 whitespace-nowrap rounded-full bg-vtk-blue-soft px-2 py-0.5 text-xs text-vtk-ink">
                            {t.functions[member.function]}
                          </span>
                        )}
                        {member.role === "LEAD" && (
                          <span className="ml-1 text-xs text-zinc-500">· {t.lead.toLowerCase()}</span>
                        )}
                        {/* Smal: post en status als tweede regel onder de naam, in
                            plaats van twee kolommen die de tabel breder maken
                            dan het scherm. */}
                        <span className="mt-0.5 block text-xs text-zinc-500 md:hidden">
                          {member.postId ? (postName.get(member.postId) ?? "?") : t.noPost}
                          {" · "}
                          <span className={member.accountState === "SUSPENDED" ? "text-red-700" : undefined}>
                            {member.accountState ? t.states[member.accountState] : L.noAccount.toLowerCase()}
                          </span>
                          {todo.includes("noForward") && (
                            <span className="text-amber-800"> · {L.noForward.toLowerCase()}</span>
                          )}
                        </span>
                      </td>
                      <td className="hidden px-3 py-2 text-zinc-700 md:table-cell">
                        {member.postId ? (postName.get(member.postId) ?? "?") : <span className="text-zinc-400">-</span>}
                      </td>
                      <td className="hidden px-3 py-2 text-zinc-600 md:table-cell">
                        {member.googleEmail ?? <span className="text-zinc-400">{t.noAccount}</span>}
                      </td>
                      <td className="hidden px-3 py-2 text-xs leading-5 md:table-cell">
                        {/* Zonder account staat er "nog geen account" in de kolom ervoor. */}
                        <span className={member.accountState === "SUSPENDED" ? "text-red-700" : "text-zinc-600"}>
                          {member.accountState ? t.states[member.accountState] : <span className="text-zinc-400">-</span>}
                        </span>
                        {todo.includes("noForward") && (
                          <span className="block text-amber-800">{L.noForward}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-zinc-400">
                        <ChevronDown
                          aria-hidden="true"
                          size={16}
                          className={`transition-transform ${open ? "rotate-180" : ""}`}
                        />
                      </td>
                    </tr>
                    {open && (
                      <tr id={detailId} className="border-b border-vtk-blue/10 bg-vtk-blue-soft/20 last:border-0">
                        <td colSpan={5} className="px-3 pb-4 pt-2">
                          <MemberDetail
                            nl={nl}
                            row={row}
                            member={member}
                            t={t}
                            errorMessages={errorMessages}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MemberDetail({
  nl,
  row,
  member,
  t,
  errorMessages,
}: {
  nl: boolean;
  row: KiesploegRow;
  member: Member;
  t: MemberTableLabels;
  errorMessages: Record<string, string>;
}) {
  return (
    <div className="space-y-3">
      <dl className="grid gap-x-6 gap-y-1 text-xs text-zinc-600 sm:grid-cols-[max-content_1fr]">
        <dt className="font-medium text-zinc-500">{t.account}</dt>
        <dd>
          {member.googleEmail ?? t.noAccount}
          {member.accountState && <> · {t.states[member.accountState]}</>}
        </dd>
        {row.current && !member.hasPostInYear && member.accountState !== "FULL" && (
          <>
            <dt className="font-medium text-zinc-500">{t.transitionTitle}</dt>
            <dd>{t.noPostThen(row.workingYear)}</dd>
          </>
        )}
        {member.aliasEmail && (
          <>
            <dt className="font-medium text-zinc-500">{t.alias}</dt>
            <dd>
              {member.aliasEmail}
              {member.aliasRemoved && <> ({t.aliasRemoved})</>}
            </dd>
          </>
        )}
        {member.accountState === "NO_GMAIL" && !member.forwardTo && (
          <>
            <dt className="font-medium text-zinc-500">{t.forwardTo}</dt>
            <dd className="text-amber-800">{t.noForward}</dd>
          </>
        )}
      </dl>

      <SaveForm
        action={saveKiesploegMemberAction}
        submitLabel={t.save}
        savingLabel={t.saving}
        savedMessage={t.saved}
        errorMessages={errorMessages}
        fallbackErrorMessage={nl ? "Opslaan is mislukt." : "Saving failed."}
        resetOnSuccess={false}
        className="flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="id" value={member.id} />
        <div className="w-44">
          <Label htmlFor={`kp-m-post-${member.id}`}>{t.post}</Label>
          <Select id={`kp-m-post-${member.id}`} name="postId" defaultValue={member.postId ?? ""}>
            <option value="">{t.noPost}</option>
            {row.posts.map((post) => (
              <option key={post.id} value={post.id}>
                {post.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-36">
          <Label htmlFor={`kp-m-function-${member.id}`}>{t.function}</Label>
          <Select id={`kp-m-function-${member.id}`} name="function" defaultValue={member.function ?? ""}>
            <option value="">{t.noFunction}</option>
            {FUNCTIONS.map((code) => (
              <option key={code} value={code}>
                {t.functions[code]}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-36">
          <Label htmlFor={`kp-m-role-${member.id}`}>{t.role}</Label>
          <Select id={`kp-m-role-${member.id}`} name="role" defaultValue={member.role}>
            <option value="MEMBER">{t.member}</option>
            <option value="LEAD">{t.lead}</option>
          </Select>
        </div>
        <div className="min-w-0 flex-1 basis-60">
          <Label htmlFor={`kp-m-forward-${member.id}`}>{t.forwardTo}</Label>
          <Input
            id={`kp-m-forward-${member.id}`}
            name="forwardTo"
            type="email"
            autoComplete="off"
            defaultValue={member.forwardTo ?? ""}
          />
        </div>
      </SaveForm>

      <div className="flex flex-wrap items-center gap-3 border-t border-vtk-blue/10 pt-3">
        {member.accountState === "SUSPENDED" && (
          <SaveForm
            action={restoreKiesploegAccountAction}
            submitLabel={t.restore}
            savingLabel={t.restoring}
            savedMessage={t.restored}
            submitVariant="ghost"
            errorMessages={errorMessages}
            fallbackErrorMessage={nl ? "Openzetten is mislukt." : "Reopening failed."}
            confirmSubmit={{
              title: t.restoreTitle,
              description: t.restoreDescription(member.name),
              confirmLabel: t.restore,
              cancelLabel: t.cancel,
            }}
          >
            <input type="hidden" name="id" value={member.id} />
          </SaveForm>
        )}
        <DeleteButton
          action={removeKiesploegMemberAction}
          fields={{ id: member.id }}
          title={t.removeMemberTitle}
          description={t.removeMemberDescription(member.name)}
          confirmLabel={t.remove}
          cancelLabel={t.cancel}
          successMessage={t.removed}
        >
          {nl ? "Uit de ploeg halen" : "Remove from the team"}
        </DeleteButton>
      </div>
    </div>
  );
}
