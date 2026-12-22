'use client';

import { useOptimistic, useTransition, type CSSProperties } from 'react';
import { setAllPreparedAction, setLinePreparedAction } from '@/app/actions/beheer';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { Group, GroupTitle, Meta, Panel, Progress } from '@/components/kit';
import { LineGrantBadge } from '@/components/grant-badge';

/**
 * De klaarzetlijst: per lijn een vinkje, met de plaats in de loods ernaast.
 *
 * Waarom optimistisch en niet gewoon een formulier: dit wordt aan een rek
 * gebruikt, twaalf keer na elkaar. Een vinkje dat een halve seconde wacht op de
 * server voelt aan als een vinkje dat niet werkte, en dan klikt iemand opnieuw.
 * Faalt de call alsnog, dan springt het vinkje terug en zegt een toast waarom.
 */
export type PrepareLine = {
  id: string;
  itemName: string;
  quantity: number;
  /** Wat het lid vroeg (M5); toont "deels: 8 van 12" als het team minder toekende. */
  requestedQuantity: number | null;
  lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  note: string | null;
  /** Waar het ligt. Enkel zichtbaar voor het team (zie M6). */
  location: string | null;
  preparedLabel: string | null;
};

export function PrepareList({ reservationId, lines }: { reservationId: string; lines: PrepareLine[] }) {
  const showToast = useToast();
  const [, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(
    lines,
    (current: PrepareLine[], change: { id: string; prepared: boolean }) =>
      current.map((line) =>
        line.id === change.id
          ? { ...line, preparedLabel: change.prepared ? 'Net klaargezet' : null }
          : line
      )
  );

  const done = optimistic.filter((line) => line.preparedLabel !== null).length;
  const total = optimistic.length;

  function toggle(line: PrepareLine, prepared: boolean) {
    startTransition(async () => {
      setOptimistic({ id: line.id, prepared });
      const result = await unsentGuard.run(() => setLinePreparedAction(line.id, prepared));
      if (result === UNSENT) return;
      if (!result.ok) showToast({ message: result.error, variant: 'error', duration: 0 });
    });
  }

  return (
    <Group labelledBy="klaarzetten">
      <GroupTitle
        id="klaarzetten"
        title="Materiaal klaarzetten"
        action={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span aria-live="polite">
              <Progress value={done} total={total} label="klaargezet" />
            </span>
            {/* Alles in één keer (M8), naast het vinken per lijn: wie de hele lijst
                al heeft klaargezet, hoeft niet twaalf keer te klikken. Omkeerbaar
                per lijn, dus zonder bevestiging. */}
            {done < total ? (
              <ConfirmActionButton
                label="Alles klaargezet"
                srLabel={`Alles klaargezet: nog ${total - done} van ${total} lijnen aanvinken`}
                action={setAllPreparedAction.bind(null, reservationId)}
                successMessage="Alles klaargezet."
                confirm={false}
              />
            ) : null}
          </span>
        }
      />
      <Panel>
        {optimistic.map((line) => {
          const prepared = line.preparedLabel !== null;
          return (
            <li key={line.id} className="kit-item">
              <label
                className="kit-row cursor-pointer hover:bg-vtk-surface-2"
                data-lead=""
                style={{ '--kit-lead-width': '28px', '--kit-lead-width-small': '28px' } as CSSProperties}
              >
                <span className="kit-lead grid h-7 w-7 place-items-center">
                  <input
                    type="checkbox"
                    checked={prepared}
                    onChange={(event) => toggle(line, event.target.checked)}
                    className="h-5 w-5 shrink-0"
                  />
                </span>
                <span className="kit-main">
                  <span className="kit-title-line">
                    {/* Enkel de naam doorstrepen: text-decoration erft door naar
                        de plaatscode, en een doorstreepte "2L A1" leest als een
                        plaats die niet meer klopt. */}
                    <span className={`kit-title ${prepared ? '!text-vtk-muted line-through' : ''}`}>
                      {line.quantity}× {line.itemName}
                    </span>
                    <LineGrantBadge line={line} />
                  </span>
                  {line.location || line.note || prepared ? (
                    <span className="kit-meta">
                      {line.location ? (
                        <Meta icon="pin" strong label="Plaats in de loods">
                          {line.location}
                        </Meta>
                      ) : null}
                      {line.note ? (
                        <Meta icon="person" label="Nota van het lid">
                          {line.note}
                        </Meta>
                      ) : null}
                      {prepared ? <Meta icon="check">{line.preparedLabel}</Meta> : null}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </Panel>
    </Group>
  );
}
