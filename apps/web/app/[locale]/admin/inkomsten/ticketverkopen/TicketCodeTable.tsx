"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Label } from "@vtk/ui";
import Link from "@/components/ui/Link";
import { AccountingCodePicker } from "@/components/admin/AccountingCodePicker";
import { IconButton } from "@/components/ui/IconButton";
import { CheckIcon, PencilIcon, UndoIcon } from "@/components/ui/icons";
import { SaveForm } from "@/components/ui/SaveForm";
import { useToast } from "@/components/ui/toast";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import type { AccountingCodeOption } from "@/lib/accounting/codes";
import type { TicketCodeState } from "@/lib/inkomsten/ticketCodes";
import { SAVE_IDLE, type SaveAction } from "@/lib/saveState";
import { Modal } from "../../admin-table";

/** Eén ticketverkoop, met de teksten al op de server gemaakt. */
export type TicketCodeItem = {
  id: string;
  title: string;
  /** De verkoop in het ticketbeheer, voor wie daar mag komen. */
  href: string | null;
  /** "Activiteiten · Concept · za 12 dec. 2026" */
  meta: string;
  /** "Aangemaakt door An Peeters, 3 dec." */
  created: string;
  state: TicketCodeState;
  codeId: string | null;
  code: string | null;
  codeName: string | null;
  /** Bij `approved`: wie en wanneer. */
  approvalNote: string | null;
  /** Bij `changed`: de code die Beheer eerder goedkeurde, "700100 Activiteiten". */
  approvedBefore: string | null;
  soldCount: number;
  /** Bestellingen die nog op betaling wachten: ook die houden hun code. */
  pendingCount: number;
  /** "12 bestellingen": online betaald, niet wat gratis of met de hand ging. */
  soldLabel: string;
  /** Ter info, wat onder een andere code verkocht werd: "3 onder 700100 Activiteiten". */
  soldOther: string[];
  /** Wat in Transacties nog te verbeteren is: "2 betalingen nog onder 700100 Activiteiten". */
  toCorrect: string[];
  /** De betalingen van deze verkoop in Transacties, zodra er iets verkocht is. */
  transactionsHref: string | null;
};

/**
 * De lijst van /admin/inkomsten/ticketverkopen. Goedkeuren is één klik op het
 * vinkje; een andere code kiezen opent een modal, met wat er al verkocht is
 * erbij, want dat blijft onder de oude code staan.
 */
export function TicketCodeTable({
  items,
  codes,
  view,
  locale,
  approveAction,
  bulkAction,
  withdrawAction,
  errorMessages,
}: {
  items: TicketCodeItem[];
  codes: AccountingCodeOption[];
  view: "open" | "approved";
  locale: "nl" | "en";
  approveAction: SaveAction;
  bulkAction: SaveAction;
  withdrawAction: SaveAction;
  errorMessages: Record<string, string>;
}) {
  const nl = locale === "nl";
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const headerBox = useRef<HTMLInputElement>(null);
  // Een rij die na het vernieuwen weg is (elders goedgekeurd), sluit de modal.
  const openItem = openId ? (items.find((item) => item.id === openId) ?? null) : null;

  // Enkel wat een code heeft, is in één keer goed te keuren; zonder code moet
  // Beheer er eerst een kiezen.
  const selectable = view === "open" ? items.filter((item) => item.codeId) : [];
  const chosen = selectable.filter((item) => selected.has(item.id));
  const everyOnPage = selectable.length > 0 && chosen.length === selectable.length;
  useEffect(() => {
    if (headerBox.current) headerBox.current.indeterminate = chosen.length > 0 && !everyOnPage;
  }, [chosen.length, everyOnPage]);

  // Een vinkje van een rij die na het vernieuwen weg is, blijft in `selected`
  // maar telt niet mee: `chosen` gaat enkel over de rijen die er nu staan.

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(everyOnPage ? new Set() : new Set(selectable.map((item) => item.id)));
  }

  function run(action: SaveAction, fields: Record<string, string>, fallback: string) {
    const form = new FormData();
    form.append("locale", locale);
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    startTransition(async () => {
      const result = await unsentGuard.run(() => action(SAVE_IDLE, form));
      if (result === UNSENT) return;
      if (result.status === "error") {
        showToast({ message: errorMessages[result.code] ?? result.detail ?? fallback, variant: "error", duration: 0 });
        return;
      }
      if (result.status === "success") showToast({ message: result.detail ?? fallback, variant: "success" });
      router.refresh();
    });
  }

  const approve = (item: TicketCodeItem) =>
    run(
      approveAction,
      { eventId: item.id, expectedCodeId: item.codeId ?? "", accountingCodeId: item.codeId ?? "" },
      nl ? "Goedgekeurd." : "Approved.",
    );
  const withdraw = (item: TicketCodeItem) =>
    run(withdrawAction, { eventId: item.id }, nl ? "Terug bij Na te kijken." : "Back under To review.");

  // Op een telefoon is een rij een raster: het vinkje links, de cellen eronder.
  const rowMobile = view === "open" ? "max-sm:grid-cols-[auto_minmax(0,1fr)]" : "max-sm:grid-cols-1";
  const cellMobile = view === "open" ? "max-sm:col-start-2 max-sm:p-0" : "max-sm:p-0";
  const headings = {
    sale: nl ? "Ticketverkoop" : "Ticket sale",
    code: nl ? "Boekhoudcode" : "Accounting code",
    sold: nl ? "Online betaald" : "Paid online",
  };

  return (
    <>
      {/* Gestapeld op een telefoon: elke cel krijgt haar kop als label erboven.
          De keuze van een code staat in een modal en niet in een rij eronder:
          deze wrapper scrollt, en snijdt dan de open lijst van de kiezer af. */}
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="max-sm:hidden">
            <tr className="border-b border-vtk-blue/12 text-left text-xs uppercase tracking-wide text-vtk-muted">
              {view === "open" ? (
                <th className="w-8 py-2 pl-3">
                  <input
                    ref={headerBox}
                    type="checkbox"
                    className="h-4 w-4 align-middle"
                    checked={everyOnPage}
                    disabled={selectable.length === 0}
                    onChange={toggleAll}
                    aria-label={nl ? "Alles op deze pagina aanvinken" : "Tick everything on this page"}
                  />
                </th>
              ) : null}
              <th className="px-3 py-2">{headings.sale}</th>
              <th className="px-3 py-2">{headings.code}</th>
              <th className="px-3 py-2">{headings.sold}</th>
              <th className="px-3 py-2">
                <span className="sr-only">{nl ? "Acties" : "Actions"}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const isSelected = selected.has(item.id);
              return (
                <tr
                  key={item.id}
                  className={`border-b border-vtk-blue/8 align-top max-sm:grid max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-3 ${rowMobile} ${isSelected ? "bg-vtk-blue-soft/60" : ""}`}
                >
                  {view === "open" ? (
                    <td className="py-2 pl-3 max-sm:row-span-4 max-sm:p-0">
                      {item.codeId ? (
                        <input
                          type="checkbox"
                          className="h-4 w-4 align-middle"
                          checked={isSelected}
                          onChange={() => toggle(item.id)}
                          aria-label={nl ? `Aanvinken: ${item.title}` : `Tick: ${item.title}`}
                        />
                      ) : null}
                    </td>
                  ) : null}
                  <td className={`px-3 py-2 ${cellMobile}`}>
                    {item.href ? (
                      <Link href={item.href} className="font-medium hover:underline">
                        {item.title}
                      </Link>
                    ) : (
                      <span className="font-medium">{item.title}</span>
                    )}
                    <span className="block text-xs text-vtk-muted">{item.meta}</span>
                    <span className="block text-xs text-vtk-muted">{item.created}</span>
                  </td>
                  <td className={`px-3 py-2 ${cellMobile}`}>
                    <span className="block text-[10.5px] font-bold uppercase tracking-wider text-vtk-muted sm:hidden">
                      {headings.code}
                    </span>
                    {/* Bovenaan de lijst, en in woorden: kleur alleen zegt het niet. */}
                    {item.state === "changed" ? (
                      <span className="mb-1 inline-block rounded-full bg-vtk-warn-soft px-2 py-0.5 text-xs font-semibold text-vtk-warn">
                        {nl ? "Code gewijzigd na goedkeuring" : "Code changed after approval"}
                      </span>
                    ) : null}
                    {item.code ? (
                      <>
                        <span className="tabular-nums">{item.code}</span>
                        <span className="block text-xs text-vtk-muted">{item.codeName}</span>
                      </>
                    ) : (
                      <span className="text-vtk-warn">{nl ? "geen code, en de verkoop loopt" : "no code, while it sells"}</span>
                    )}
                    {item.approvedBefore ? (
                      <span className="mt-0.5 block text-xs text-vtk-warn">
                        {nl ? `Eerder goedgekeurd: ${item.approvedBefore}` : `Approved before: ${item.approvedBefore}`}
                      </span>
                    ) : null}
                    {item.approvalNote ? <span className="mt-0.5 block text-xs text-vtk-muted">{item.approvalNote}</span> : null}
                  </td>
                  <td className={`px-3 py-2 ${cellMobile}`}>
                    <span className="block text-[10.5px] font-bold uppercase tracking-wider text-vtk-muted sm:hidden">
                      {headings.sold}
                    </span>
                    <span className="tabular-nums">{item.soldLabel}</span>
                    {item.soldOther.map((line) => (
                      <span key={line} className="block text-xs text-vtk-muted">
                        {line}
                      </span>
                    ))}
                    {/* Wat nog te doen is, en enkel zolang het te doen is: de
                        bestellingen hierboven houden hun code voorgoed. */}
                    {item.toCorrect.map((line) => (
                      <span key={line} className="block text-xs font-semibold text-vtk-warn">
                        {line}
                      </span>
                    ))}
                    {item.transactionsHref ? (
                      <Link href={item.transactionsHref} className="block text-xs text-vtk-navy underline underline-offset-2">
                        {nl ? "Betalingen" : "Payments"}
                      </Link>
                    ) : null}
                  </td>
                  <td className={`px-3 py-2 ${cellMobile}`}>
                    <div className="flex justify-end gap-1.5 max-sm:justify-start">
                      {view === "open" ? (
                        <IconButton
                          label={nl ? "Goedkeuren: de code klopt" : "Approve: the code is right"}
                          srLabel={nl ? `Goedkeuren: ${item.title}` : `Approve: ${item.title}`}
                          onClick={() => approve(item)}
                          disabled={pending || !item.codeId}
                        >
                          <CheckIcon />
                        </IconButton>
                      ) : null}
                      <IconButton
                        label={nl ? "Andere code kiezen" : "Choose another code"}
                        srLabel={nl ? `Andere code kiezen: ${item.title}` : `Choose another code: ${item.title}`}
                        onClick={() => setOpenId(item.id)}
                        aria-haspopup="dialog"
                      >
                        <PencilIcon />
                      </IconButton>
                      {view === "approved" ? (
                        <IconButton
                          label={nl ? "Terug naar Na te kijken" : "Back to To review"}
                          srLabel={nl ? `Terug naar Na te kijken: ${item.title}` : `Back to To review: ${item.title}`}
                          onClick={() => withdraw(item)}
                          disabled={pending}
                        >
                          <UndoIcon />
                        </IconButton>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* `overflowVisible`: het formulier is kort, en een modal die scrollt,
          snijdt de open lijst van de kiezer af tot drie regels. */}
      {openItem ? (
        <Modal
          title={`${nl ? "Andere code" : "Another code"}: ${openItem.title}`}
          onClose={() => setOpenId(null)}
          overflowVisible
        >
          <ChangeCodeForm
            item={openItem}
            codes={codes}
            locale={locale}
            action={approveAction}
            errorMessages={errorMessages}
            onDone={() => {
              setOpenId(null);
              router.refresh();
            }}
          />
        </Modal>
      ) : null}

      {view === "open" && chosen.length > 0 ? (
        <div className="sticky bottom-3 z-10 mt-4 rounded-2xl border border-vtk-blue/15 bg-white p-4 shadow-lg">
          <SaveForm
            action={bulkAction}
            submitLabel={nl ? `${chosen.length} goedkeuren` : `Approve ${chosen.length}`}
            savingLabel={nl ? "Bezig met goedkeuren..." : "Approving..."}
            savedMessage={nl ? "Goedgekeurd." : "Approved."}
            errorMessages={errorMessages}
            fallbackErrorMessage={nl ? "Goedkeuren mislukt." : "Could not approve."}
            onSuccess={() => {
              setSelected(new Set());
              router.refresh();
            }}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <input type="hidden" name="locale" value={locale} />
            {chosen.map((item) => (
              <input key={item.id} type="hidden" name="item" value={`${item.id}:${item.codeId}`} />
            ))}
            <p className="text-sm">
              <span className="font-medium">
                {nl
                  ? `${chosen.length} ${chosen.length === 1 ? "ticketverkoop" : "ticketverkopen"} aangevinkt`
                  : `${chosen.length} ticket ${chosen.length === 1 ? "sale" : "sales"} ticked`}
              </span>
              <span className="block text-vtk-muted">
                {nl ? "Elk met de code die er nu staat." : "Each with the code shown now."}
              </span>
            </p>
          </SaveForm>
        </div>
      ) : null}
    </>
  );
}

/**
 * Een andere code kiezen en meteen goedkeuren, in een modal. Wat al verkocht
 * is, houdt zijn code: die stond in de betaalinfo bij Mollie of Bancontact.
 */
function ChangeCodeForm({
  item,
  codes,
  locale,
  action,
  errorMessages,
  onDone,
}: {
  item: TicketCodeItem;
  codes: AccountingCodeOption[];
  locale: "nl" | "en";
  action: SaveAction;
  errorMessages: Record<string, string>;
  onDone: () => void;
}) {
  const nl = locale === "nl";
  const uid = useId();
  // Ook wat nog op betaling wacht: die bestelling nam de code al over, en een
  // betaling die later lukt, gebruikt die kopie.
  const pending = item.pendingCount;
  const pendingText = nl
    ? `${pending} ${pending === 1 ? "bestelling wacht" : "bestellingen wachten"} nog op betaling`
    : `${pending} ${pending === 1 ? "order is" : "orders are"} still waiting for payment`;
  const keptLabel =
    item.soldCount > 0
      ? `${nl ? "Al online betaald" : "Already paid online"}: ${item.soldLabel}${pending > 0 ? `${nl ? ", en" : ", and"} ${pendingText}` : ""}`
      : `${pendingText.charAt(0).toUpperCase()}${pendingText.slice(1)}`;
  return (
    <SaveForm
      action={action}
      submitLabel={nl ? "Opslaan en goedkeuren" : "Save and approve"}
      submitSize="sm"
      savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
      savedMessage={nl ? "Opgeslagen en goedgekeurd." : "Saved and approved."}
      errorMessages={errorMessages}
      fallbackErrorMessage={nl ? "Opslaan mislukt." : "Could not save."}
      resetOnSuccess={false}
      onSuccess={onDone}
      className="space-y-3"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="eventId" value={item.id} />
      <input type="hidden" name="expectedCodeId" value={item.codeId ?? ""} />
      <div>
        <Label htmlFor={`${uid}-code`}>{nl ? "Boekhoudcode" : "Accounting code"}</Label>
        {/* De kiezer leest `defaultValue` maar één keer. Vernieuwt de lijst
            terwijl de modal openstaat (een andere rij goedgekeurd) met een
            nieuwe code van de post, dan volgt `expectedCodeId` die al; zonder
            `key` keurde opslaan dan de oude code uit de kiezer goed. */}
        <AccountingCodePicker
          key={item.codeId ?? ""}
          id={`${uid}-code`}
          codes={codes}
          name="accountingCodeId"
          defaultValue={item.codeId}
          required
          locale={locale}
        />
      </div>
      <p className="max-w-2xl text-sm text-vtk-muted">
        {item.soldCount > 0 || item.pendingCount > 0
          ? nl
            ? `${keptLabel}. Die houden hun code, want die staat in hun betaalinfo bij Mollie of Bancontact. De code die je hier kiest, geldt voor bestellingen vanaf nu. Moeten de betalingen van voordien ook onder deze code, verbeter ze dan in Transacties.`
            : `${keptLabel}. They keep their code, as it is in their payment details at Mollie or Bancontact. The code you choose here applies to orders from now on. If the earlier payments belong under this code too, correct them in Transactions.`
          : nl
            ? "Nog niets verkocht: elke bestelling krijgt de code die je hier kiest."
            : "Nothing sold yet: every order gets the code you choose here."}
        {item.soldCount > 0 && item.transactionsHref ? (
          <>
            {" "}
            <Link href={item.transactionsHref} className="text-vtk-navy underline underline-offset-2">
              {nl ? "Naar hun betalingen" : "To their payments"}
            </Link>
          </>
        ) : null}
      </p>
    </SaveForm>
  );
}
