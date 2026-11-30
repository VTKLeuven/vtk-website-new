"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label } from "@vtk/ui";
import { IconButton } from "@/components/ui/IconButton";
import { CloseIcon } from "@/components/ui/icons";
import { formatEuro } from "@/lib/theokot";
import { CARD_NOTE_MAX, CARD_PAYMENT_MAX_CENTS, parseEuroCents, type CardPaymentStatus } from "@/lib/theokotCardPayment";
import {
  addCardLine,
  cardLinesNote,
  cardLinesTotal,
  type CardLine,
  type CardTiles,
} from "@/lib/theokotCardTiles";
import { startCardPaymentAction, startDirectCardPaymentAction } from "@/app/actions/theokot-card";
import { CardPaymentProgress, releaseFocus, useCardPayment, type CardPayment } from "./useCardPayment";

/** De bestelling waarvoor de kassa nu rekent: de student links op de balie. */
export type KassaOrder = {
  orderId: string;
  name: string;
  /** Wat er voor de bestelling nog te betalen is (`orderAmountDueCents`). */
  amountDueCents: number;
  /** Een betaling die al op de SumUp staat, bv. na opnieuw scannen. */
  pendingPayment: CardPayment | null;
};

/** Eén rij onder "Vandaag op de SumUp"; zie `listTodayCardPayments`. */
export type KassaTodayRow = {
  id: string;
  time: string;
  label: string | null;
  note: string | null;
  amountCents: number;
  status: CardPaymentStatus;
};

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("nl-BE") + text.slice(1);

function statusWord(status: CardPaymentStatus, nl: boolean): string | null {
  if (status === "PENDING") return nl ? "wacht" : "waiting";
  if (status === "FAILED") return nl ? "niet gelukt" : "failed";
  if (status === "CANCELLED") return nl ? "afgebroken" : "cancelled";
  return null;
}

/**
 * De SumUp-kassa naast de balie: één ticket met de bestelling van de student
 * links (wanneer er iets te betalen is) en wat er bijkomt, en één knop die het
 * geheel op de SumUp zet. Zonder student is het een los bedrag. Het
 * aanraakscherm van de SumUp hoeft daarvoor niet te werken: deze kassa is zijn
 * toetsenbord.
 *
 * Iets erbij gaat in twee tikken: een bedragtegel en, als je wil, waarvoor. Een
 * knop voor "waarvoor" met een prijs kiest het bedrag zelf; een tegel die je
 * daarna kiest, wint. Theokot zet de tegels en knoppen in Instellingen
 * (`lib/theokotCardTiles.ts`).
 *
 * Een betaling die op de SumUp staat, blijft hier staan tot ze afgelopen is,
 * ook wanneer de shifter links al de volgende student zoekt.
 */
export function SumUpKassa({
  nl,
  tiles,
  order,
  today,
  onPaid,
  onAnnounce,
}: {
  nl: boolean;
  tiles: CardTiles;
  order: KassaOrder | null;
  today: KassaTodayRow[];
  /** Een betaling is gelukt; `orderId` is `null` voor een los bedrag. */
  onPaid: (orderId: string | null, payment: CardPayment) => void;
  onAnnounce: (message: string) => void;
}) {
  const router = useRouter();
  const headingId = useId();
  const otherAmountId = useId();
  const otherNoteId = useId();
  const amountErrorId = useId();
  const otherAmountRef = useRef<HTMLInputElement | null>(null);
  // Na een klik op "Ander…" of "anders…" hoort de focus in het veld dat dan
  // verschijnt, meteen bij het tekenen: de balie stuurt elke toets die niet in
  // een veld valt naar het scanveld (`shouldRedirectToScanner`).
  const focusNext = useRef<"amount" | "note" | null>(null);
  const focusWhenAsked = (which: "amount" | "note") => (element: HTMLInputElement | null) => {
    if (which === "amount") otherAmountRef.current = element;
    if (element && focusNext.current === which) {
      focusNext.current = null;
      element.focus();
    }
  };

  const [lines, setLines] = useState<CardLine[]>([]);
  const [amount, setAmount] = useState<number | "other" | null>(null);
  const [otherAmount, setOtherAmount] = useState("");
  const [item, setItem] = useState<number | "other" | null>(null);
  const [otherNote, setOtherNote] = useState("");
  const [triedOther, setTriedOther] = useState(false);
  // Voor wie de laatste betaling vertrok: links kan intussen al iemand anders staan.
  const [sentFor, setSentFor] = useState<{ orderId: string | null; name: string | null } | null>(null);

  const card = useCardPayment({
    nl,
    initial: null,
    onAnnounce,
    onSettled(payment) {
      if (payment.status === "SUCCESSFUL") {
        setLines([]);
        onPaid(sentFor?.orderId ?? null, payment);
      }
      // "Vandaag op de SumUp" komt van de server.
      router.refresh();
    },
  });
  const busy = card.payment?.status === "PENDING";

  // Een andere student links: een nieuw ticket. Wat er zonder student al
  // klaarstond (een drankje), gaat wel mee naar de eerste student die volgt.
  const orderKey = order?.orderId ?? null;
  const [seenOrder, setSeenOrder] = useState<string | null>(null);
  if (seenOrder !== orderKey) {
    setSeenOrder(orderKey);
    const paidHere = card.payment?.status === "SUCCESSFUL" && (orderKey === null || sentFor?.orderId === seenOrder);
    if (!busy && !paidHere) {
      if (seenOrder !== null) {
        setLines([]);
        clearPick();
      }
      if (order?.pendingPayment) {
        card.adopt(order.pendingPayment);
        setSentFor({ orderId: order.orderId, name: order.name });
      } else card.reset();
    }
  }

  const orderCents = order && order.amountDueCents > 0 ? order.amountDueCents : 0;
  const extrasCents = cardLinesTotal(lines);
  const total = orderCents + extrasCents;
  const tooMuch = total > CARD_PAYMENT_MAX_CENTS;

  const pickedCents = amount === "other" ? parseEuroCents(otherAmount) : amount;
  const pickedLabel =
    item === "other" ? otherNote.trim() || null : item !== null ? (tiles.items[item]?.label ?? null) : null;
  const otherInvalid = amount === "other" && triedOther && otherAmount.trim() !== "" && pickedCents === null;

  function clearPick() {
    setAmount(null);
    setOtherAmount("");
    setItem(null);
    setOtherNote("");
    setTriedOther(false);
  }

  function pickAmount(next: number | "other") {
    if (card.payment && !busy) card.reset();
    if (amount === next && next !== "other") {
      setAmount(null);
      return;
    }
    setAmount(next);
    if (next === "other") {
      if (otherAmountRef.current) otherAmountRef.current.focus();
      else focusNext.current = "amount";
    }
  }

  function pickItem(index: number | "other") {
    if (card.payment && !busy) card.reset();
    if (item === index) {
      setItem(null);
      return;
    }
    setItem(index);
    if (index === "other") {
      focusNext.current = "note";
      return;
    }
    // Een knop met een prijs kiest ook het bedrag.
    const cents = tiles.items[index]?.cents ?? null;
    if (cents === null) return;
    if (tiles.amounts.includes(cents)) {
      setAmount(cents);
      setOtherAmount("");
    } else {
      setAmount("other");
      setOtherAmount((cents / 100).toFixed(2).replace(".", ","));
    }
  }

  function add() {
    setTriedOther(true);
    if (pickedCents === null || pickedCents <= 0) {
      if (amount === "other") otherAmountRef.current?.focus();
      return;
    }
    const next = addCardLine(lines, { label: pickedLabel, unitCents: pickedCents });
    setLines(next);
    clearPick();
    onAnnounce(
      nl
        ? `${pickedLabel ? `${capitalize(pickedLabel)} ` : ""}${formatEuro(pickedCents)} erbij. Totaal ${formatEuro(orderCents + cardLinesTotal(next))}.`
        : `${pickedLabel ? `${capitalize(pickedLabel)} ` : ""}${formatEuro(pickedCents)} added. Total ${formatEuro(orderCents + cardLinesTotal(next))}.`,
    );
  }

  function removeLine(index: number) {
    setLines((current) => current.filter((_, i) => i !== index));
  }

  function send() {
    if (total <= 0 || tooMuch || busy) return;
    const note = cardLinesNote(lines);
    setSentFor({ orderId: orderCents > 0 ? order!.orderId : null, name: orderCents > 0 ? order!.name : null });
    card.start(
      () =>
        orderCents > 0
          ? startCardPaymentAction(order!.orderId, order!.amountDueCents, extrasCents, note)
          : startDirectCardPaymentAction(extrasCents, note),
      () => {
        clearPick();
        releaseFocus();
      },
    );
  }

  const subtitle = busy
    ? sentFor?.name
      ? nl
        ? `Voor ${sentFor.name}`
        : `For ${sentFor.name}`
      : nl
        ? "Los bedrag"
        : "Separate amount"
    : orderCents > 0
      ? nl
        ? `Voor ${order!.name}`
        : `For ${order!.name}`
      : nl
        ? "Los bedrag, zonder bestelling"
        : "Separate amount, without an order";

  // Wat er op de SumUp staat, komt uit de betaling zelf: ook een betaling die
  // de kassa overnam, toont zo bestelling en bijbestelling.
  const pendingOrderCents = busy ? card.payment!.amountCents - card.payment!.extraCents : 0;

  return (
    <Card
      className="space-y-4 p-5 shadow-[inset_3px_0_0_var(--yellow)] print:hidden"
      role="region"
      aria-labelledby={headingId}
    >
      <div>
        <h2 id={headingId} className="text-base font-semibold text-vtk-ink">
          SumUp
        </h2>
        <p className="text-sm text-vtk-muted">{subtitle}</p>
      </div>

      {busy ? (
        <ul className="space-y-1.5 border-b border-vtk-blue/10 pb-3 text-sm tabular-nums text-vtk-ink">
          {pendingOrderCents > 0 ? (
            <li className="flex justify-between gap-3">
              <span>{nl ? "Bestelling" : "Order"}</span>
              <span>{formatEuro(pendingOrderCents)}</span>
            </li>
          ) : null}
          {card.payment!.extraCents > 0 ? (
            <li className="flex justify-between gap-3">
              <span className="min-w-0">{card.payment!.note ? capitalize(card.payment!.note) : nl ? "Erbij" : "Extra"}</span>
              <span>{formatEuro(card.payment!.extraCents)}</span>
            </li>
          ) : null}
        </ul>
      ) : orderCents > 0 || lines.length > 0 ? (
        <ul className="space-y-1.5 border-b border-vtk-blue/10 pb-3 text-sm tabular-nums text-vtk-ink">
          {orderCents > 0 ? (
            <li className="flex min-h-8 items-center justify-between gap-3">
              <span>{nl ? "Bestelling" : "Order"}</span>
              <span>{formatEuro(orderCents)}</span>
            </li>
          ) : null}
          {lines.map((line, index) => {
            const name = line.label ? capitalize(line.label) : nl ? "Erbij" : "Extra";
            return (
              <li key={`${line.label}-${line.unitCents}`} className="flex min-h-8 items-center justify-between gap-3">
                <span className="min-w-0">
                  {line.quantity > 1 ? `${line.quantity}× ` : ""}
                  {name}
                </span>
                <span className="flex items-center gap-2">
                  {formatEuro(line.unitCents * line.quantity)}
                  <IconButton
                    label={nl ? "Weghalen" : "Remove"}
                    srLabel={nl ? `Weghalen: ${name}` : `Remove: ${name}`}
                    onClick={() => removeLine(index)}
                  >
                    <CloseIcon />
                  </IconButton>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {busy || card.payment?.status === "SUCCESSFUL" ? (
        <CardPaymentProgress nl={nl} payment={card.payment} pending={card.pending} onCancel={card.cancel} />
      ) : null}

      {busy ? null : (
        <div className="space-y-3">
          <div>
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-vtk-muted">
              {orderCents > 0 ? (nl ? "Erbij" : "Extra") : nl ? "Bedrag" : "Amount"}
            </span>
            <div
              className="grid grid-cols-3 gap-1.5"
              role="group"
              aria-label={orderCents > 0 ? (nl ? "Bedrag erbij" : "Extra amount") : nl ? "Bedrag" : "Amount"}
            >
              {tiles.amounts.map((cents) => (
                <TileButton key={cents} pressed={amount === cents} onClick={() => pickAmount(cents)}>
                  {(cents / 100).toFixed(2).replace(".", ",")}
                </TileButton>
              ))}
              <TileButton pressed={amount === "other"} onClick={() => pickAmount("other")} small>
                {nl ? "Ander…" : "Other…"}
              </TileButton>
            </div>
            {amount === "other" ? (
              <div className="mt-2">
                <Label htmlFor={otherAmountId} className="sr-only">
                  {nl ? "Ander bedrag" : "Other amount"}
                </Label>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-vtk-muted"
                  >
                    €
                  </span>
                  <Input
                    id={otherAmountId}
                    ref={focusWhenAsked("amount")}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="1,50"
                    value={otherAmount}
                    className="h-11 pl-7 text-base tabular-nums"
                    onChange={(event) => setOtherAmount(event.target.value)}
                    onBlur={() => setTriedOther(true)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        add();
                      }
                    }}
                    aria-invalid={otherInvalid || undefined}
                    aria-describedby={otherInvalid ? amountErrorId : undefined}
                  />
                </div>
                {otherInvalid ? (
                  <p id={amountErrorId} className="mt-1 text-sm text-vtk-danger">
                    {nl ? "Tik een bedrag zoals 1,50." : "Type an amount such as 1.50."}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          {tiles.items.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={nl ? "Waarvoor" : "What for"}>
              {tiles.items.map((tile, index) => (
                <ChipButton key={`${index}-${tile.label}`} pressed={item === index} onClick={() => pickItem(index)}>
                  {tile.label}
                  {tile.cents !== null ? (
                    <span className="ml-1.5 tabular-nums text-vtk-muted">
                      {(tile.cents / 100).toFixed(2).replace(".", ",")}
                    </span>
                  ) : null}
                </ChipButton>
              ))}
              <ChipButton pressed={item === "other"} onClick={() => pickItem("other")}>
                {nl ? "anders…" : "other…"}
              </ChipButton>
            </div>
          ) : null}
          {tiles.items.length === 0 || item === "other" ? (
            <div>
              <Label htmlFor={otherNoteId} className={tiles.items.length > 0 ? "sr-only" : undefined}>
                {nl ? "Waarvoor (mag leeg)" : "What for (optional)"}
              </Label>
              <Input
                id={otherNoteId}
                ref={focusWhenAsked("note")}
                autoComplete="off"
                maxLength={CARD_NOTE_MAX}
                placeholder={nl ? "cola" : "coke"}
                value={otherNote}
                className="h-10"
                onChange={(event) => {
                  setOtherNote(event.target.value);
                  if (tiles.items.length === 0) setItem(event.target.value.trim() ? "other" : null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    add();
                  }
                }}
              />
            </div>
          ) : null}

          <Button variant="ghost" className="w-full" onClick={add} disabled={pickedCents === null}>
            {pickedCents === null
              ? nl
                ? "Kies een bedrag"
                : "Choose an amount"
              : `${pickedLabel ? `${capitalize(pickedLabel)} ` : ""}${formatEuro(pickedCents)} ${nl ? "toevoegen" : "add"}`}
          </Button>
        </div>
      )}

      <div className="flex items-baseline justify-between border-t border-vtk-blue/10 pt-3 text-xl font-semibold tabular-nums text-vtk-ink">
        <span>{nl ? "Totaal" : "Total"}</span>
        <span>{formatEuro(busy ? card.payment!.amountCents : total)}</span>
      </div>

      {busy ? null : (
        <>
          {tooMuch ? (
            <p className="text-sm text-vtk-danger">
              {nl
                ? `Meer dan ${formatEuro(CARD_PAYMENT_MAX_CENTS)} zet de balie niet op de SumUp. Haal iets weg.`
                : `The counter does not put more than ${formatEuro(CARD_PAYMENT_MAX_CENTS)} on the SumUp. Remove something.`}
            </p>
          ) : null}
          <Button className="h-12 w-full text-base" onClick={send} disabled={card.pending || total <= 0 || tooMuch}>
            {card.pending
              ? nl
                ? "Naar de SumUp sturen..."
                : "Sending to the SumUp..."
              : nl
                ? "Naar de SumUp sturen"
                : "Send to the SumUp"}
          </Button>
        </>
      )}
      {card.error ? (
        <p className="text-sm text-vtk-danger" role="alert">
          {card.error}
        </p>
      ) : null}

      {today.length > 0 ? (
        <div className="border-t border-vtk-blue/10 pt-3">
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-vtk-muted">
            {nl ? "Vandaag op de SumUp" : "Today on the SumUp"}
          </h3>
          <ul className="space-y-1 text-sm tabular-nums text-vtk-muted">
            {today.map((row) => {
              const word = statusWord(row.status, nl);
              return (
                <li key={row.id} className="flex justify-between gap-3">
                  <span className="min-w-0">
                    {row.time} · {row.label ?? (nl ? "Los bedrag" : "Separate amount")}
                    {row.note ? ` + ${row.note}` : ""}
                    {word ? <span className="font-medium text-vtk-ink"> · {word}</span> : null}
                  </span>
                  <span className={row.status === "SUCCESSFUL" ? undefined : "line-through"}>
                    {formatEuro(row.amountCents)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

function TileButton({
  pressed,
  onClick,
  small = false,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  small?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`h-12 rounded-xl border bg-vtk-surface-elevated tabular-nums text-vtk-ink transition-colors hover:bg-vtk-blue-soft/60 ${
        small ? "text-sm font-medium" : "text-base font-semibold"
      } ${pressed ? "border-2 border-vtk-navy bg-vtk-blue-soft" : "border-vtk-muted/60"}`}
    >
      {children}
    </button>
  );
}

function ChipButton({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-8 items-center rounded-full border px-3 text-sm text-vtk-ink transition-colors hover:bg-vtk-blue-soft/60 ${
        pressed ? "border-2 border-vtk-navy bg-vtk-blue-soft" : "border-vtk-muted/60 bg-vtk-surface-elevated"
      }`}
    >
      {children}
    </button>
  );
}
