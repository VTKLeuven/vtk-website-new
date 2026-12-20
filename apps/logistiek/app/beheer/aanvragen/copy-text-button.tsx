'use client';

import { useState } from 'react';
import { useToast } from '@vtk/ui/toast';
import { LogisticsIcon } from '@/components/logistics-icon';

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
    <button
      type="button"
      onClick={copy}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-vtk-navy/15 px-3.5 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
    >
      <LogisticsIcon name={copied ? 'check' : 'note'} className="h-4 w-4" />
      {copied ? 'Gekopieerd' : label}
    </button>
  );
}
