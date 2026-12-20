"use client";

import { useTransition } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { CheckIcon, UndoIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import type { SaveState } from "@/lib/saveState";

/**
 * Een uitbetaling van Mollie of SumUp afvinken tegen het uittreksel, of het vinkje
 * weghalen. Geen bevestiging: het vinkje is met één klik terug te zetten, en
 * het zegt enkel dat iemand het bedrag op het uittreksel zag.
 */
export function PayoutCheckButton({
  reference,
  checked,
  locked = false,
  action,
  locale,
  errorMessages,
}: {
  reference: string;
  checked: boolean;
  locked?: boolean;
  action: (formData: FormData) => Promise<SaveState>;
  locale: "nl" | "en";
  errorMessages: Record<string, string>;
}) {
  const nl = locale === "nl";
  const showToast = useToast();
  const [pending, startTransition] = useTransition();

  function toggle() {
    const form = new FormData();
    form.append("reference", reference);
    form.append("checked", checked ? "0" : "1");
    startTransition(async () => {
      const result = await unsentGuard.run(() => action(form));
      // Niet bij de server geraakt: de melding staat er al, het vinkje blijft zoals het was.
      if (result === UNSENT) return;
      if (result.status === "error") {
        showToast({
          message: errorMessages[result.code] ?? result.detail ?? (nl ? "Dat lukte niet." : "That did not work."),
          variant: "error",
          duration: 0,
        });
        return;
      }
      showToast({
        message: checked
          ? nl
            ? "Vinkje weggehaald."
            : "Check removed."
          : nl
            ? "Afgevinkt tegen het uittreksel."
            : "Checked against the bank statement.",
        variant: "success",
      });
    });
  }

  return checked ? (
    <IconButton
      label={locked ? (nl ? "Afgesloten periode" : "Closed period") : nl ? "Vinkje weghalen" : "Remove check"}
      srLabel={locked ? (nl ? `Afgesloten periode: ${reference}` : `Closed period: ${reference}`) : nl ? `Vinkje weghalen: ${reference}` : `Remove check: ${reference}`}
      onClick={toggle}
      disabled={pending || locked}
    >
      <UndoIcon />
    </IconButton>
  ) : (
    <IconButton
      label={locked ? (nl ? "Afgesloten periode" : "Closed period") : nl ? "Afvinken: staat zo op het uittreksel" : "Check: matches the bank statement"}
      srLabel={locked ? (nl ? `Afgesloten periode: ${reference}` : `Closed period: ${reference}`) : nl ? `Afvinken: ${reference}` : `Check: ${reference}`}
      onClick={toggle}
      disabled={pending || locked}
    >
      <CheckIcon />
    </IconButton>
  );
}
