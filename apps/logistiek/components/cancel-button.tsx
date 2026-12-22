'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ConfirmDialog } from '@vtk/ui';
import type { ActionResult } from '@/app/actions/uitleen';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/* Annuleren is onomkeerbaar en krijgt dus altijd eerst een bevestigings-modal
   (zie CLAUDE.md > UX-conventies). */
export function CancelButton({
  label,
  dialogTitle,
  dialogDescription,
  action,
  locale = 'nl',
}: {
  label: string;
  dialogTitle: string;
  dialogDescription: string;
  action: () => Promise<ActionResult>;
  locale?: 'nl' | 'en';
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await unsentGuard.run(() => action());
      if (result === UNSENT) {
        // De rode melding staat er al; de dialoog zou ze toedekken.
        setOpen(false);
        return;
      }
      if (result.ok) {
        setOpen(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <>
      <Button type="button" variant="dangerOutline" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {error ? (
        <p role="alert" className="kit-field-error basis-full">
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        open={open}
        title={dialogTitle}
        description={dialogDescription}
        confirmLabel={locale === 'en' ? 'Yes, cancel' : 'Ja, annuleren'}
        cancelLabel={locale === 'en' ? 'Back' : 'Terug'}
        pending={pending}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
