'use client';

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input, Select } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import type { ActionResult } from '@/app/actions/uitleen';
import type { ProvincieCatalogueRow } from '@/lib/provincie/server';

export type MatchableItem = { id: string; name: string; categoryName: string | null };

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

/**
 * "Koppel aan ons item": één dialoog voor de hele tabel, met een zoekveld over
 * onze items. Een keuzelijst per rij zou een paar honderd rijen maal een paar
 * honderd opties in de pagina zetten.
 */
export function LinkDialog({
  row,
  items,
  onClose,
  onLink,
}: {
  row: ProvincieCatalogueRow | null;
  items: MatchableItem[];
  onClose: () => void;
  onLink: (itemId: string) => Promise<ActionResult>;
}) {
  const titleId = useId();
  const searchId = useId();
  const listId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const showToast = useToast();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [pending, startTransition] = useTransition();
  const open = row !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setSelected('');
    if (!dialog.open) dialog.showModal();
    searchRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  const linkedIds = useMemo(() => new Set(row?.matches.map((item) => item.id) ?? []), [row]);
  const options = useMemo(() => {
    const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
    return items.filter(
      (item) =>
        !linkedIds.has(item.id) &&
        words.every((word) => normalize(`${item.name} ${item.categoryName ?? ''}`).includes(word))
    );
  }, [items, linkedIds, query]);

  // Wat de lijst als gekozen toont: de keuze als ze nog in de lijst staat,
  // anders de eerste. Een keuzelijst toont altijd een regel als gekozen, en
  // "Koppelen" moet doen wat er te zien is.
  const chosen = options.some((item) => item.id === selected) ? selected : (options[0]?.id ?? '');

  function submit() {
    if (!chosen) {
      showToast({ message: 'Kies eerst een item van ons.', variant: 'error', duration: 0 });
      return;
    }
    startTransition(async () => {
      const result = await unsentGuard.run(() => onLink(chosen));
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Gekoppeld.', variant: 'success' });
        onClose();
        router.refresh();
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-vtk-muted/60 bg-vtk-surface-elevated p-0 text-vtk-ink shadow-lg backdrop:bg-vtk-scrim/60"
    >
      {row ? (
        <form
          className="grid gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div>
            <h2 id={titleId} className="font-semibold text-vtk-ink">
              Koppel aan ons item
            </h2>
            <p className="mt-1 text-sm text-vtk-muted">
              Bij welk item van ons hoort &quot;{row.name}&quot; van de provincie? Een lid ziet het dan op de pagina van
              dat item.
            </p>
          </div>
          <div className="grid gap-1">
            <label htmlFor={searchId} className="text-xs font-medium text-vtk-muted">
              Zoek in onze items
            </label>
            <Input
              ref={searchRef}
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor={listId} className="text-xs font-medium text-vtk-muted">
              Item ({options.length})
            </label>
            <Select
              id={listId}
              size={8}
              value={chosen}
              onChange={(event) => setSelected(event.target.value)}
              onDoubleClick={() => submit()}
              className="h-auto"
            >
              {options.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.categoryName ? `${item.name} (${item.categoryName})` : item.name}
                </option>
              ))}
            </Select>
            {options.length === 0 ? (
              <p className="text-sm text-vtk-muted" role="status">
                Geen item van ons met die naam.
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={pending}>
              Annuleren
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={pending}>
              Koppelen
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
