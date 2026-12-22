'use client';

import { useState } from 'react';
import { useToast } from '@vtk/ui/toast';
import { ActionButton } from '@/components/kit';

/**
 * Kopieert een stuk platte tekst naar het klembord. Het vinkje blijft in de knop
 * staan (niet enkel in een melding), zodat je ziet dat het gelukt is.
 */
export function CopyTextButton({ text, label }: { text: string; label: string }) {
  const showToast = useToast();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast({ message: 'Gekopieerd.', variant: 'success' });
    } catch {
      showToast({ message: 'Kopiëren lukte niet; selecteer de lijst zelf.', variant: 'error', duration: 0 });
    }
  }

  return (
    <ActionButton variant="light" size="small" icon={copied ? 'check' : 'copy'} onClick={copy}>
      {copied ? 'Gekopieerd' : label}
    </ActionButton>
  );
}
