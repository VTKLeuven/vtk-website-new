"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@vtk/ui";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { formatEuro } from "@/lib/theokot";
import {
  cancelCardPaymentAction,
  cardPaymentStatusAction,
  startCardPaymentAction,
} from "@/app/actions/theokot-card";
import type { CardPaymentStatus } from "@/lib/theokotCardPayment";

/** Zo vaak vraagt de balie of de student al betaald heeft. */
const POLL_MS = 2000;

type Payment = { paymentId: string; status: CardPaymentStatus; amountCents: number; message?: string | null };

/**
 * Betalen met de SumUp Solo van deze balie-pc, onder een bestelling op de
 * balie. Eén knop zet wat er nog te betalen is op de Solo; daarna vraagt de
 * balie om de twee seconden aan de server of het gelukt is (die vraagt het aan
 * SumUp). Het bedrag kiest de shifter niet: dat is wat de balie toont.
 */
export function CardPaymentPanel({
  nl,
  orderId,
  amountDueCents,
  readerName,
  initial,
  onAnnounce,
}: {
  nl: boolean;
  orderId: string;
  amountDueCents: number;
  readerName: string | null;
  initial: Payment | null;
  onAnnounce: (message: string) => void;
}) {
  const [payment, setPayment] = useState<Payment | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const polling = useRef(false);
  const solo = readerName ? `${nl ? "de Solo" : "the Solo"} (${readerName})` : nl ? "de Solo" : "the Solo";

  function settle(next: Payment) {
    setPayment(next);
    if (next.status === "SUCCESSFUL") {
      setError(null);
      onAnnounce(nl ? `Betaald met de kaart: ${formatEuro(next.amountCents)}.` : `Paid by card: ${formatEuro(next.amountCents)}.`);
    } else if (next.status === "FAILED" || next.status === "CANCELLED") {
      const message =
        next.message ?? (nl ? "De betaling op de Solo is niet gelukt." : "The payment on the Solo did not go through.");
      setError(message);
      onAnnounce(message);
    }
  }

  // Zolang er een betaling op de Solo staat: om de twee seconden vragen.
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

  function start() {
    setError(null);
    startTransition(async () => {
      const res = await unsentGuard.run(() => startCardPaymentAction(orderId, amountDueCents));
      if (res === UNSENT) return;
      if (!res.ok) {
        setError(res.error);
        onAnnounce(res.error);
        return;
      }
      if (res.payment.status === "PENDING") {
        setPayment(res.payment);
        onAnnounce(
          nl
            ? `${formatEuro(res.payment.amountCents)} staat op ${solo}. Wacht op de kaart.`
            : `${formatEuro(res.payment.amountCents)} is on ${solo}. Waiting for the card.`,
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

  if (payment?.status === "SUCCESSFUL") {
    return (
      <div className="mb-2 rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-800">
        ✓ {nl ? "Betaald met de kaart" : "Paid by card"}: {formatEuro(payment.amountCents)}
      </div>
    );
  }

  return (
    <div className="mb-2">
      {waiting ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-vtk-navy/15 bg-vtk-surface px-3 py-2 text-sm"
          aria-live="polite"
        >
          <span className="font-medium text-vtk-ink">
            {nl
              ? `${formatEuro(payment.amountCents)} staat op ${solo}. Wacht op de kaart…`
              : `${formatEuro(payment.amountCents)} is on ${solo}. Waiting for the card…`}
          </span>
          <Button variant="ghost" size="sm" onClick={cancel} disabled={pending}>
            {nl ? "Afbreken op de Solo" : "Cancel on the Solo"}
          </Button>
        </div>
      ) : (
        <Button variant="ghost" onClick={start} disabled={pending || amountDueCents <= 0} className="w-full">
          {pending
            ? nl
              ? "Naar de Solo sturen..."
              : "Sending to the Solo..."
            : nl
              ? `Betalen met de kaart: ${formatEuro(amountDueCents)}`
              : `Pay by card: ${formatEuro(amountDueCents)}`}
        </Button>
      )}
      {error ? (
        <p className="mt-2 text-sm text-vtk-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
