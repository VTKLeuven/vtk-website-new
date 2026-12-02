"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { UserRoundPlus } from "lucide-react";
import { ConfirmDialog } from "@vtk/ui";
import { useToast } from "@/components/ui/toast";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { transferTicketAction } from "@/app/actions/ticketTransfer";
import { SAVE_IDLE } from "@/lib/saveState";
import { normalizeRNumber } from "@/lib/theokotPickupQuery";

const TEXT = {
  nl: {
    open: "Overdragen",
    label: "R-nummer van wie het ticket krijgt",
    help: "Die persoon moet een account op vtk.be hebben. Je kan niemand opzoeken: geef het volledige r-nummer.",
    submit: "Overdragen",
    cancel: "Annuleren",
    invalid: "Dat is geen r-nummer: een r gevolgd door zeven cijfers.",
    confirmTitle: "Ticket overdragen?",
    confirm: (who: string, r: string) =>
      `Het ticket van ${who} gaat naar het account met r-nummer ${r}. Jij ziet het daarna niet meer en kan het niet terugnemen; enkel de nieuwe houder kan het teruggeven. Het ticket krijgt een nieuwe QR-code: de pdf, de wallet-pas of de mail die je al had of doorstuurde, werkt niet meer aan de ingang. De nieuwe houder krijgt het ticket per mail.`,
    confirmLabel: "Overdragen",
    done: (r: string) => `Overgedragen aan ${r}. Het ticket is per mail onderweg.`,
    errors: {
      NOT_YOURS: "Dit ticket staat niet (meer) op jouw account.",
      NOT_VALID: "Dit ticket is niet meer geldig en kan niet overgedragen worden.",
      CHECKED_IN: "Dit ticket is al gescand aan de ingang.",
      EVENT_OVER: "Het event is voorbij; overdragen kan niet meer.",
      HONORARY: "Een erelidticket is persoonlijk en kan niet overgedragen worden.",
      REFUND_PENDING: "Er loopt een terugbetaling voor dit ticket. Wacht tot die rond is.",
      INVALID_R_NUMBER: "Dat is geen r-nummer: een r gevolgd door zeven cijfers.",
      RECIPIENT_NOT_FOUND: "Er is geen account met dat r-nummer. Vraag de ontvanger eerst in te loggen op vtk.be en het r-nummer in te vullen.",
      SELF: "Dat is je eigen r-nummer.",
      RECIPIENT_HAS_CARD_TICKET: "Die persoon heeft al een ticket voor dit event op de studentenkaart.",
      TOO_MANY_ATTEMPTS: "Te veel pogingen met een onbekend r-nummer. Probeer het binnen een uur opnieuw.",
      LOGIN_REQUIRED: "Log opnieuw in om een ticket over te dragen.",
    } as Record<string, string>,
    fallback: "Overdragen is niet gelukt. Probeer het opnieuw.",
  },
  en: {
    open: "Transfer",
    label: "Student number (r-number) of the recipient",
    help: "They need an account on vtk.be. You cannot look anyone up: enter the full r-number.",
    submit: "Transfer",
    cancel: "Cancel",
    invalid: "That is not an r-number: an r followed by seven digits.",
    confirmTitle: "Transfer this ticket?",
    confirm: (who: string, r: string) =>
      `${who}'s ticket goes to the account with r-number ${r}. You will no longer see it and cannot take it back; only the new holder can return it. The ticket gets a new QR code: the PDF, wallet pass or email you already had or forwarded no longer works at the entrance. The new holder receives the ticket by email.`,
    confirmLabel: "Transfer",
    done: (r: string) => `Transferred to ${r}. The ticket is on its way by email.`,
    errors: {
      NOT_YOURS: "This ticket is not (or no longer) on your account.",
      NOT_VALID: "This ticket is no longer valid and cannot be transferred.",
      CHECKED_IN: "This ticket has already been scanned at the entrance.",
      EVENT_OVER: "The event is over; it can no longer be transferred.",
      HONORARY: "An honorary member ticket is personal and cannot be transferred.",
      REFUND_PENDING: "A refund is pending for this ticket. Wait until it is done.",
      INVALID_R_NUMBER: "That is not an r-number: an r followed by seven digits.",
      RECIPIENT_NOT_FOUND: "There is no account with that r-number. Ask the recipient to log in on vtk.be and fill in their r-number first.",
      SELF: "That is your own r-number.",
      RECIPIENT_HAS_CARD_TICKET: "That person already has a ticket for this event on their student card.",
      TOO_MANY_ATTEMPTS: "Too many attempts with an unknown r-number. Try again within an hour.",
      LOGIN_REQUIRED: "Log in again to transfer a ticket.",
    } as Record<string, string>,
    fallback: "The transfer failed. Please try again.",
  },
};

/**
 * "Overdragen" op een ticket: naar het account met een r-nummer dat je zelf
 * intikt. Bewust geen zoekveld en geen naam vooraf (zie
 * `lib/ticketing/transfer.ts`). Eerst een bevestiging, want het ticket is daarna
 * weg uit je account en de QR die je had, vervalt.
 */
export function TicketTransfer({
  ticketId,
  attendeeName,
  locale,
}: {
  ticketId: string;
  attendeeName: string;
  locale: "nl" | "en";
}) {
  const t = TEXT[locale];
  const router = useRouter();
  const showToast = useToast();
  const fieldId = useId();
  const helpId = useId();
  const errorId = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  // Net op "Overdragen" geklikt: het veld is wat je nu wil.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    // Enter in het veld opent ook eerst de bevestiging.
    event.preventDefault();
    const rNumber = normalizeRNumber(value);
    if (!rNumber) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setConfirming(rNumber);
  }

  function transfer(rNumber: string) {
    const data = new FormData();
    data.set("ticketId", ticketId);
    data.set("rNumber", rNumber);
    startTransition(async () => {
      const result = await unsentGuard.run(() => transferTicketAction(SAVE_IDLE, data));
      setConfirming(null);
      if (result === UNSENT) return;
      if (result.status === "success") {
        showToast({ message: t.done(rNumber), variant: "success" });
        setOpen(false);
        setValue("");
        router.refresh();
      } else if (result.status === "error") {
        showToast({ message: t.errors[result.code] ?? t.fallback, variant: "error", duration: 0 });
      }
    });
  }

  if (!open) {
    return (
      <button type="button" className="ticket-secondary-button" onClick={() => setOpen(true)}>
        <UserRoundPlus size={17} aria-hidden="true" />
        {t.open}
      </button>
    );
  }

  return (
    <>
      <form className="ticket-transfer" onSubmit={onSubmit} noValidate>
        <label htmlFor={fieldId}>{t.label}</label>
        <div className="ticket-transfer-row">
          <input
            id={fieldId}
            name="rNumber"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              if (invalid) setInvalid(false);
            }}
            placeholder="r0123456"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={12}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${errorId} ${helpId}` : helpId}
            ref={inputRef}
          />
          <button type="submit" className="ticket-primary-button" disabled={pending}>
            {t.submit}
          </button>
          <button
            type="button"
            className="ticket-secondary-button"
            onClick={() => {
              setOpen(false);
              setInvalid(false);
            }}
            disabled={pending}
          >
            {t.cancel}
          </button>
        </div>
        {invalid ? (
          <p id={errorId} className="ticket-transfer-error" role="alert">
            {t.invalid}
          </p>
        ) : null}
        <p id={helpId} className="ticket-transfer-help">
          {t.help}
        </p>
      </form>
      <ConfirmDialog
        open={confirming !== null}
        title={t.confirmTitle}
        description={confirming ? t.confirm(attendeeName, confirming) : undefined}
        confirmLabel={t.confirmLabel}
        cancelLabel={t.cancel}
        pending={pending}
        onConfirm={() => confirming && transfer(confirming)}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
