'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmDialog } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import {
  bulkMarkPickedUpAction,
  bulkMarkReturnedAction,
  type BulkActionResult,
} from '@/app/actions/beheer';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { ActionButton } from '@/components/kit';

type Selection = {
  selected: Set<string>;
  /** Ids van de zichtbare aanvragen die flesserke-lijnen hebben (zie `BulkActionBar`). */
  flesserkeIds: Set<string>;
  toggle: (id: string, checked: boolean) => void;
  setMany: (ids: string[], checked: boolean) => void;
  clear: () => void;
};

const SelectionContext = createContext<Selection | null>(null);

function useSelection(): Selection {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('useSelection must be used within a <BulkSelectionProvider>');
  return ctx;
}

/**
 * Bewaart welke aanvragen aangevinkt zijn voor een bulk-actie (N4). Enkel rond
 * "Goedgekeurd" en "Buiten", elk apart: de andere groepen krijgen geen
 * bulk-acties, dus die rijen hebben geen checkbox en delen deze context niet.
 *
 * `flesserkeIds` komt van de server (welke van de getoonde aanvragen
 * flesserke-lijnen hebben) zodat de actiebalk vóór de klik al kan waarschuwen
 * dat een bulk-terugbrenging die aanvragen overslaat.
 */
export function BulkSelectionProvider({
  children,
  flesserkeIds,
}: {
  children: ReactNode;
  flesserkeIds: string[];
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const flesserkeSet = useMemo(() => new Set(flesserkeIds), [flesserkeIds]);

  const toggle = useCallback((id: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const setMany = useCallback((ids: string[], checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => setSelected(new Set()), []);

  const value = useMemo(
    () => ({ selected, flesserkeIds: flesserkeSet, toggle, setMany, clear }),
    [selected, flesserkeSet, toggle, setMany, clear]
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function RowSelectCheckbox({ id, label }: { id: string; label: string }) {
  const { selected, toggle } = useSelection();
  return (
    <label className="-mx-2 grid h-11 w-8 cursor-pointer place-items-center">
      <input
        type="checkbox"
        checked={selected.has(id)}
        onChange={(event) => toggle(id, event.target.checked)}
        aria-label={label}
        className="h-4 w-4 shrink-0"
      />
    </label>
  );
}

export function SelectAllCheckbox({ ids }: { ids: string[] }) {
  const { selected, setMany } = useSelection();
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  if (ids.length === 0) return null;
  return (
    <label className="flex min-h-8 cursor-pointer items-center gap-2 text-[13px] font-medium text-vtk-muted">
      <input
        type="checkbox"
        checked={allSelected}
        onChange={(event) => setMany(ids, event.target.checked)}
        className="h-4 w-4"
      />
      Alles selecteren
    </label>
  );
}

type BulkAction = 'pickedUp' | 'returned';

const ACTION_LABELS: Record<BulkAction, string> = {
  pickedUp: 'Markeer als afgehaald',
  returned: 'Markeer als teruggebracht',
};

/**
 * Actiebalk onder de kop van "Goedgekeurd" of "Buiten": de knop komt pas zodra
 * er iets aangevinkt is, met het aantal in de tekst. Elke groep heeft enkel de
 * stap die haar aanvragen kunnen maken. Een aanvraag die intussen gewijzigd is,
 * blokkeert de rest van de batch niet: de server action verwerkt wat kan en de
 * toast meldt hoeveel er gelukt zijn.
 */
export function BulkActionBar({
  ids,
  action,
}: {
  /** De rijen die nu in beeld staan; enkel daarvan gaat iets mee. */
  ids: string[];
  action: BulkAction;
}) {
  const { selected, flesserkeIds, clear } = useSelection();
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);

  const chosen = ids.filter((id) => selected.has(id));
  const count = chosen.length;

  function run() {
    startTransition(async () => {
      const result: BulkActionResult | typeof UNSENT = await unsentGuard.run(() =>
        action === 'pickedUp' ? bulkMarkPickedUpAction(chosen) : bulkMarkReturnedAction(chosen)
      );
      setConfirming(false);
      if (result === UNSENT) return;
      if (result.succeeded > 0) {
        clear();
        router.refresh();
      }
      // Overgeslagen aanvragen tellen hier als "niet gelukt": ze blijven wachten
      // op iemand, dus de melding mag niet vanzelf verdwijnen.
      const incomplete = result.failed > 0 || result.skipped > 0;
      showToast({
        message: result.message,
        variant: incomplete ? 'error' : 'success',
        duration: incomplete ? 0 : undefined,
      });
    });
  }

  if (count === 0) return null;

  const plural = count === 1 ? 'aanvraag' : 'aanvragen';
  // Vóór de klik zeggen wat er niet mee zal gaan; achteraf melden dat er iets
  // overgeslagen is, leest als een fout van de gebruiker.
  const drinksSelected = chosen.filter((id) => flesserkeIds.has(id)).length;

  const chosenText = count === 1 ? 'de geselecteerde aanvraag' : 'de geselecteerde aanvragen';

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[18px] border border-vtk-navy/15 bg-vtk-surface py-2 pl-[18px] pr-2">
      <p className="text-sm font-medium text-vtk-ink" role="status">
        {count} {plural} geselecteerd
      </p>
      <ActionButton
        icon={action === 'pickedUp' ? 'forward' : 'undo'}
        onClick={() => setConfirming(true)}
        disabled={pending}
      >
        {ACTION_LABELS[action]} ({count})
      </ActionButton>

      <ConfirmDialog
        open={confirming}
        title={`${count} ${plural} als ${action === 'pickedUp' ? 'afgehaald' : 'teruggebracht'} markeren?`}
        description={
          action === 'pickedUp'
            ? `Dit zet ${chosenText} op "Afgehaald". Enkel goedgekeurde aanvragen kunnen deze stap maken; de rest wordt overgeslagen en gemeld.`
            : `Dit zet ${chosenText} op "Teruggebracht". Enkel afgehaalde aanvragen kunnen deze stap maken; de rest wordt overgeslagen en gemeld.${
                drinksSelected > 0
                  ? ` ${drinksSelected} van je selectie ${drinksSelected === 1 ? 'bevat' : 'bevatten'} flesserke en ${drinksSelected === 1 ? 'blijft' : 'blijven'} staan: daar moet je per lijn invullen hoeveel er terugkwam, anders wordt alles als verbruikt afgeboekt.`
                  : ''
              }`
        }
        confirmLabel={ACTION_LABELS[action]}
        cancelLabel="Annuleren"
        destructive={false}
        pending={pending}
        onConfirm={run}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
