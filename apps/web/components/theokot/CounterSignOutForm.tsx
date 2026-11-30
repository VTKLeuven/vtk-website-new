"use client";

import { useRouter } from "next/navigation";
import { SaveForm } from "@/components/ui/SaveForm";
import { signOutAtCounterAction } from "@/app/actions/theokot-counter";

/**
 * Uitloggen op de balie-pc, zonder van de balie weg te gaan.
 *
 * Na het uitloggen ververst de pagina zelf: de render die met de action
 * meekomt, hoort nog bij dezelfde request en kent de sessie van ervoor, dus
 * zonder een nieuwe request bleef de melding "je bent ingelogd" staan.
 */
export function CounterSignOutForm({ nl }: { nl: boolean }) {
  const router = useRouter();
  return (
    <SaveForm
      action={signOutAtCounterAction}
      onSuccess={() => router.refresh()}
      submitLabel={nl ? "Uitloggen" : "Log out"}
      submitVariant="ghost"
      submitSize="sm"
      savingLabel={nl ? "Bezig met uitloggen..." : "Logging out..."}
      savedMessage={nl ? "Uitgelogd. De balie blijft open op deze pc." : "Logged out. The counter stays open on this PC."}
      fallbackErrorMessage={nl ? "Uitloggen mislukt." : "Logging out failed."}
      disableAutoTranslate
    />
  );
}
