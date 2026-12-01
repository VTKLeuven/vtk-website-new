"use client";

import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { useOptimistic, useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import { setPraesidiumOwnPostApprovalAction } from "@/app/actions/praesidiumShifts";

/**
 * Een shift van de eigen post (Fakbar op een Fakbarshift) goedkeuren. Zolang
 * dat niet gebeurde, staat er een rood bolletje, hier en bij de naam in de
 * lijst. Nog eens klikken neemt de goedkeuring terug. Slaat meteen op en meldt
 * het met een toast; de knop toont de nieuwe stand al voor de server antwoordt.
 */
export function OwnPostApproval({
  shiftId,
  userId,
  approved,
  locale,
  srContext,
}: {
  shiftId: string;
  userId: string;
  approved: boolean;
  locale: "nl" | "en";
  /** Welke shift, voor een screenreader: "Neventapper, wo 14 okt". */
  srContext: string;
}) {
  const nl = locale === "nl";
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(approved);

  function toggle() {
    const next = !shown;
    startTransition(async () => {
      setShown(next);
      const data = new FormData();
      data.set("shiftId", shiftId);
      data.set("userId", userId);
      data.set("approved", next ? "1" : "0");
      const result = await unsentGuard.run(() => setPraesidiumOwnPostApprovalAction(data));
      if (result === UNSENT) {
        setShown(!next);
        return;
      }
      if (result.status === "error") {
        showToast({
          message: nl
            ? "Niet opgeslagen: deze inschrijving bestaat niet meer. Herlaad de pagina."
            : "Not saved: this registration no longer exists. Reload the page.",
          variant: "error",
          duration: 0,
        });
        return;
      }
      showToast({
        message: next
          ? nl
            ? "Shift bij de eigen post goedgekeurd."
            : "Shift at own post approved."
          : nl
            ? "Goedkeuring teruggenomen; de shift staat weer als na te kijken."
            : "Approval withdrawn; the shift is marked for review again.",
        variant: "success",
      });
    });
  }

  const text = shown
    ? nl
      ? "Eigen post · goedgekeurd"
      : "Own post · approved"
    : nl
      ? "Eigen post · goedkeuren"
      : "Own post · approve";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={shown}
      aria-label={`${text}: ${srContext}`}
      title={
        shown
          ? nl
            ? "Shift bij de eigen post, goedgekeurd. Klik om de goedkeuring terug te nemen."
            : "Shift at own post, approved. Click to withdraw the approval."
          : nl
            ? "Opgenomen bij de eigen post. Klik om goed te keuren; dan verdwijnt het rode bolletje."
            : "Taken at own post. Click to approve; the red dot then disappears."
      }
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors disabled:opacity-60 ${
        shown
          ? "border-vtk-blue/15 bg-white text-vtk-muted hover:border-vtk-blue/30 hover:text-vtk-ink"
          : "border-vtk-danger-line/40 bg-vtk-danger-soft text-vtk-danger hover:border-vtk-danger-line"
      }`}
    >
      <span aria-hidden className={`inline-block size-2 rounded-full ${shown ? "bg-[var(--chart-3)]" : "bg-vtk-danger-line"}`} />
      {text}
    </button>
  );
}
