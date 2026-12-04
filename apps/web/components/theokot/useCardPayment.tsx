"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@vtk/ui";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { formatEuro } from "@/lib/theokot";
import { cancelCardPaymentAction, cardPaymentStatusAction, type CardPaymentResult } from "@/app/actions/theokot-card";
import type { CardPaymentStatus } from "@/lib/theokotCardPayment";

/** Zo vaak vraagt de balie of de student al betaald heeft. */
const POLL_MS = 2000;

export type CardPayment = {
  paymentId: string;
  status: CardPaymentStatus;
  amountCents: number;
  extraCents: number;
  note: string | null;
  message?: string | null;
};

/**
 * Het verloop van één betaling op de SumUp, voor de kassa aan de balie
 * (`SumUpKassa`): starten, om de twee seconden aan de server vragen of het
 * gelukt is (die vraagt het aan SumUp), en afbreken. `onSettled` loopt één keer
 * wanneer een betaling afgelopen is, gelukt of niet.
 */
export function useCardPayment({
  nl,
  initial,
  onAnnounce,
  onSettled,
}: {
  nl: boolean;
  initial: CardPayment | null;
  onAnnounce: (message: string) => void;
  onSettled?: (payment: CardPayment) => void;
}) {
  const [payment, setPayment] = useState<CardPayment | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const polling = useRef(false);
  // De poll-lus houdt de `settle` van de render waarin ze startte; via de ref
  // ziet ze toch de laatste `onSettled`, met de laatste stand van de kassa.
  const settledRef = useRef(onSettled);
  useEffect(() => {
    settledRef.current = onSettled;
  });

  function settle(next: CardPayment) {
    setPayment(next);
    settledRef.current?.(next);
    if (next.status === "SUCCESSFUL") {
      setError(null);
      onAnnounce(nl ? `Betaald met de kaart: ${formatEuro(next.amountCents)}.` : `Paid by card: ${formatEuro(next.amountCents)}.`);
    } else if (next.status === "FAILED" || next.status === "CANCELLED") {
      const message =
        next.message ?? (nl ? "De betaling op de SumUp is niet gelukt." : "The payment on the SumUp did not go through.");
      setError(message);
      onAnnounce(message);
    }
  }

  // Zolang er een betaling op de SumUp staat: om de twee seconden vragen.
  const waiting = payment?.status === "PENDING";
  const paymentId = payment?.paymentId;
  useEffect(() => {
    if (!waiting || !paymentId) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      if (polling.current || stopped) return;
      polling.current = true;
      try {
        const res = await unsentGuard.run(() => cardPaymentStatusAction(paymentId));
        if (res === UNSENT || stopped) return;
        if (!res.ok) {
          setError(res.error);
          return;
        }
        if (res.payment.status !== "PENDING") settle(res.payment);
      } finally {
        polling.current = false;
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
    // `settle` is elke render nieuw; dit hoort enkel te lopen per betaling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, paymentId]);

  /** Stuurt een betaling naar de SumUp. `onSent` loopt wanneer SumUp ze aanvaardde. */
  function start(send: () => Promise<CardPaymentResult>, onSent?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await unsentGuard.run(send);
      if (res === UNSENT) return;
      if (!res.ok) {
        setError(res.error);
        onAnnounce(res.error);
        return;
      }
      onSent?.();
      if (res.payment.status === "PENDING") {
        setPayment(res.payment);
        onAnnounce(
          nl
            ? `${formatEuro(res.payment.amountCents)} staat op de SumUp. Wacht op de kaart.`
            : `${formatEuro(res.payment.amountCents)} is on the SumUp. Waiting for the card.`,
        );
      } else settle(res.payment);
    });
  }

  function cancel() {
    if (!paymentId) return;
    startTransition(async () => {
      const res = await unsentGuard.run(() => cancelCardPaymentAction(paymentId));
      if (res === UNSENT) return;
      if (!res.ok) setError(res.error);
      // Het eigenlijke "afgebroken" komt via de volgende vraag aan de server.
    });
  }

  function reset() {
    setPayment(null);
    setError(null);
  }

  /** Neemt een betaling over die al loopt, bv. van een student die opnieuw gescand wordt. */
  function adopt(next: CardPayment | null) {
    setPayment(next);
    setError(null);
  }

  return { payment, waiting, error, pending, start, cancel, reset, adopt };
}

/** "Waarvan € 1,00 bijbestelling: cola", of niets zonder bijbestelling. */
export function extraLabel(payment: Pick<CardPayment, "amountCents" | "extraCents" | "note">, nl: boolean): string {
  if (payment.extraCents <= 0 || payment.extraCents === payment.amountCents) {
    return payment.note ? ` (${payment.note})` : "";
  }
  const what = payment.note ? `: ${payment.note}` : "";
  return nl
    ? ` (waarvan ${formatEuro(payment.extraCents)} bijbestelling${what})`
    : ` (of which ${formatEuro(payment.extraCents)} extra${what})`;
}

/** Wat er te zien is terwijl een betaling op de SumUp wacht, en wanneer ze gelukt is. */
export function CardPaymentProgress({
  nl,
  payment,
  pending,
  onCancel,
}: {
  nl: boolean;
  payment: CardPayment | null;
  pending: boolean;
  onCancel: () => void;
}) {
  if (!payment) return null;
  if (payment.status === "SUCCESSFUL") {
    return (
      <div className="rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-800">
        ✓ {nl ? "Betaald met de kaart" : "Paid by card"}: {formatEuro(payment.amountCents)}
        {extraLabel(payment, nl)}
      </div>
    );
  }
  if (payment.status !== "PENDING") return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-vtk-navy/15 bg-vtk-surface px-3 py-2 text-sm">
      <span className="font-medium text-vtk-ink">
        {nl
          ? `${formatEuro(payment.amountCents)} staat op de SumUp. Wacht op de kaart…`
          : `${formatEuro(payment.amountCents)} is on the SumUp. Waiting for the card…`}
      </span>
      <Button variant="ghost" size="sm" onClick={onCancel} disabled={pending} aria-keyshortcuts="Escape">
        <span>{nl ? "Afbreken op de SumUp" : "Cancel on the SumUp"}</span>
        <kbd
          aria-hidden="true"
          className="ml-1.5 rounded border border-current/25 px-1 py-0.5 font-sans text-[10px] font-medium leading-none opacity-75"
        >
          Esc
        </kbd>
      </Button>
    </div>
  );
}

/** Na het versturen de focus uit het bedragveld: de volgende kaartscan hoort in het scanveld. */
export function releaseFocus() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
