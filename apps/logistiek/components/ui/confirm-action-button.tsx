'use client';

import type { ReactNode } from 'react';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmDialog } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import type { ActionResult } from '@/app/actions/uitleen';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Knop voor een beheer-actie met bevestiging vooraf en een toast achteraf.
 * Zet `confirm` uit voor onschuldige, omkeerbare acties (die krijgen enkel de
 * toast); onomkeerbare acties houden de bevestigings-modal (CLAUDE.md).
 */
export function ConfirmActionButton({
  label,
  srLabel,
  confirmLabel,
  cancelLabel = 'Annuleren',
  action,
  successMessage,
  dialogTitle,
  dialogDescription,
  confirm = true,
  destructive = false,
  variant = 'ghost',
  icon,
  redirectTo,
}: {
  /** Tooltip en aria-label van de knop; geef hier de context mee ("Verwijderen: Career Fair"). */
  label: string;
  /**
   * Context voor een screenreader. Bij tekst is de zichtbare tekst kort
   * gehouden ("Niet met de kar") en hoort er nog bij wiens knop het is, anders
   * hoort een screenreader tien keer dezelfde zin. Bij een icoon is `label` de
   * tooltip; geef je dan ook `srLabel` mee, dan wordt dat de aria-label
   * ("Ontkoppelen: bestelling 40288042"), zoals bij `IconButton` op vtk.be.
   */
  srLabel?: string;
  /** Korte knoptekst in de bevestigingsdialoog; standaard `label`. */
  confirmLabel?: string;
  /** De annuleerknop van de dialoog; standaard Nederlands, want het beheer is dat. */
  cancelLabel?: string;
  action: () => Promise<ActionResult>;
  successMessage: string;
  dialogTitle?: string;
  dialogDescription?: ReactNode;
  confirm?: boolean;
  destructive?: boolean;
  /** `primary` is de ene belangrijke knop van een scherm en is groter dan de rest. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerOutline';
  icon?: ReactNode;
  /**
   * Na een geslaagde actie hierheen in plaats van de pagina te herladen. Voor
   * verwijderen vanop de pagina van het ding zelf: die bestaat daarna niet meer.
   */
  redirectTo?: string;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      const result = await unsentGuard.run(() => action());
      // Ook wanneer de actie de server nooit bereikte: de rode melding staat er
      // dan al, en een dialoog die openblijft, dekt ze toe.
      setOpen(false);
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? successMessage, variant: 'success' });
        if (redirectTo) router.push(redirectTo);
        else router.refresh();
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  // Dezelfde vormen als `IconButton` en `ActionButton` uit de kit; daar is het
  // icoon een naam, hier geeft de aanroeper een element mee.
  const danger = variant === 'danger' || (destructive && Boolean(icon));

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => (confirm ? setOpen(true) : run())}
        className={icon ? 'kit-round' : 'kit-button'}
        data-variant={
          icon || variant === 'primary' ? undefined : danger ? 'danger' : variant === 'secondary' ? 'yellow' : 'light'
        }
        data-size={!icon && variant === 'primary' ? undefined : 'small'}
        data-tone={icon && danger ? 'danger' : undefined}
        aria-label={icon ? (srLabel ?? label) : srLabel}
        title={icon ? label : undefined}
      >
        {icon ?? label}
      </button>
      {confirm ? (
        <ConfirmDialog
          open={open}
          title={dialogTitle ?? `${label}?`}
          description={dialogDescription}
          confirmLabel={confirmLabel ?? label}
          cancelLabel={cancelLabel}
          destructive={destructive}
          pending={pending}
          onConfirm={run}
          onCancel={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
