'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UitleenReservationStatus } from '@prisma/client';
import { Button, ConfirmDialog } from '@vtk/ui';
import { InfoTip } from '@vtk/ui/info-tip';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import {
  confirmFlesserkeRequestAction,
  rejectFlesserkeRequestAction,
  setFlesserkeLineNoteAction,
  setFlesserkeLineQuantityAction,
  setFlesserkeLineStatusAction,
} from '@/app/actions/beheer';
import type { FlesserkeLineState } from '@/app/actions/beheer/flesserke-aanvragen';
import { useEditing } from '@/app/beheer/aanvragen/[id]/editing-context';
import {
  DecisionButton,
  LineList,
  LineNote,
  LineRow,
  LineStock,
} from '@/app/beheer/aanvragen/[id]/line-row';
import { FlesserkeItemName } from '@/components/flesserke-item-name';
import { LineGrantBadge } from '@/components/grant-badge';
import { fieldClass, Group, GroupTitle, Meta, Section, Tag } from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { QuantityInput } from '@/components/quantity-input';
import { confirmOutcome, decisionProgress } from '@/lib/flesserke-decision';
import { requestedOf, type LineStatus } from '@/lib/line-grant';

/** Eén flesserke-lijn zoals de server ze aan het bord geeft. */
export type BoardLine = {
  id: string;
  itemName: string;
  /** Merk en inhoud, "Jupiler, 25 cl"; leeg wanneer onbekend. */
  detail: string;
  categoryName: string | null;
  colruytUrl: string | null;
  location: string | null;
  quantity: number;
  requestedQuantity: number | null;
  lineStatus: LineStatus;
  adminNote: string | null;
  returnedQuantity: number | null;
  /** Vrij voor deze aanvraag, zonder wat ze zelf vasthoudt; enkel zolang ze open is. */
  available: number | null;
  expiry: { tone: 'warn' | 'danger'; label: string } | null;
};

type LineState = FlesserkeLineState;

/** Een aantal moet een tikfout overleven, geen voorraad: die controle doet de server. */
const STEPPER_MAX = 9999;
/** Zo lang na de laatste klik op min of plus wordt het aantal bewaard. */
const QUANTITY_DEBOUNCE_MS = 600;

const STATE_WORD: Record<LineStatus, string> = {
  REQUESTED: 'Open',
  APPROVED: 'Goedgekeurd',
  REJECTED: 'Geweigerd',
};

function stateOf(line: BoardLine): LineState {
  return {
    id: line.id,
    lineStatus: line.lineStatus,
    quantity: line.quantity,
    requestedQuantity: line.requestedQuantity,
    adminNote: line.adminNote,
  };
}

/**
 * De lijnen van een flesserke-aanvraag, met per lijn goedkeuren, weigeren en
 * het aantal, en eronder de knoppen voor de hele aanvraag (M26), op dezelfde
 * plaats als de beslissing over een materiaalaanvraag.
 *
 * Elke klik gaat meteen naar de server: wie de pagina herlaadt of na een
 * collega opent, ziet hoever het beslissen staat. Het bord toont de klik al
 * voor het antwoord er is, en zet ze terug als de server weigert (met een rode
 * melding die blijft staan). Het lid merkt niets tot "Bevestigen".
 */
export function DecisionBoard({
  reservationId,
  status,
  lines,
}: {
  reservationId: string;
  status: UitleenReservationStatus;
  lines: BoardLine[];
}) {
  const router = useRouter();
  const showToast = useToast();
  const { editing } = useEditing();
  const open = status === 'REQUESTED';
  const interactive = open && !editing;

  const [rows, setRows] = useState<Record<string, LineState>>(() =>
    Object.fromEntries(lines.map((line) => [line.id, stateOf(line)]))
  );
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((line) => [line.id, line.adminNote ?? '']))
  );
  // Wat er per lijn nog onderweg is: een klik die de server nog niet bevestigde
  // (`inflight`), of een aantal dat nog bewaard moet worden (`scheduled`).
  const [inflight, setInflight] = useState<Record<string, number>>({});
  const [scheduled, setScheduled] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [focusedNote, setFocusedNote] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // De server stuurt na elke actie de pagina opnieuw. Wat hier nog onderweg is
  // of net getypt wordt, blijft staan; de rest volgt de server, ook wat een
  // collega intussen deed.
  const [seen, setSeen] = useState(lines);
  if (seen !== lines) {
    setSeen(lines);
    setRows((previous) =>
      Object.fromEntries(
        lines.map((line) => {
          const busy = (inflight[line.id] ?? 0) > 0 || scheduled[line.id];
          return [line.id, busy && previous[line.id] ? previous[line.id] : stateOf(line)];
        })
      )
    );
    setNotes((previous) =>
      Object.fromEntries(
        lines.map((line) => [
          line.id,
          focusedNote === line.id && previous[line.id] !== undefined ? previous[line.id] : (line.adminNote ?? ''),
        ])
      )
    );
  }

  // Het laatste wat de server van elke lijn bevestigde: daarheen terug als een
  // klik mislukt.
  const confirmed = useRef(new Map<string, LineState>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const sequence = useRef(new Map<string, number>());
  useEffect(() => {
    for (const line of lines) {
      if (!confirmed.current.has(line.id)) confirmed.current.set(line.id, stateOf(line));
    }
  }, [lines]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  const current = lines.map((line) => ({ ...line, ...(rows[line.id] ?? stateOf(line)) }));
  const progress = decisionProgress(current);
  const busy = Object.keys(inflight).length > 0 || Object.keys(scheduled).length > 0;

  function begin(id: string) {
    setInflight((previous) => ({ ...previous, [id]: (previous[id] ?? 0) + 1 }));
    setSaved((previous) => ({ ...previous, [id]: false }));
  }

  function finish(id: string, ok: boolean) {
    setInflight((previous) => {
      const left = (previous[id] ?? 1) - 1;
      const next = { ...previous };
      if (left <= 0) delete next[id];
      else next[id] = left;
      return next;
    });
    setSaved((previous) => ({ ...previous, [id]: ok }));
  }

  function revert(id: string, field: 'lineStatus' | 'quantity' | 'adminNote') {
    const good = confirmed.current.get(id);
    const line = lines.find((candidate) => candidate.id === id);
    const fallback = good ?? (line ? stateOf(line) : null);
    if (!fallback) return;
    setRows((previous) => ({ ...previous, [id]: { ...previous[id], [field]: fallback[field] } }));
    if (field === 'adminNote') setNotes((previous) => ({ ...previous, [id]: fallback.adminNote ?? '' }));
  }

  function fail(message: string) {
    showToast({ message, variant: 'error', duration: 0 });
  }

  async function decide(line: BoardLine, next: LineStatus) {
    setRows((previous) => ({ ...previous, [line.id]: { ...previous[line.id], lineStatus: next } }));
    begin(line.id);
    const result = await unsentGuard.run(() => setFlesserkeLineStatusAction(line.id, next));
    if (result === UNSENT) {
      revert(line.id, 'lineStatus');
      finish(line.id, false);
      return;
    }
    if (!result.ok) {
      revert(line.id, 'lineStatus');
      finish(line.id, false);
      fail(result.error);
      return;
    }
    confirmed.current.set(line.id, result.line);
    // Een aantal dat nog bewaard moet worden, blijft staan zoals het getypt is.
    const quantityPending = timers.current.has(line.id);
    setRows((previous) => ({
      ...previous,
      [line.id]: {
        ...result.line,
        quantity: quantityPending ? (previous[line.id]?.quantity ?? result.line.quantity) : result.line.quantity,
      },
    }));
    setAnnouncement(`${line.itemName}: ${STATE_WORD[result.line.lineStatus].toLowerCase()}, bewaard.`);
    finish(line.id, true);
  }

  async function saveQuantity(line: BoardLine, quantity: number) {
    setScheduled((previous) => {
      const next = { ...previous };
      delete next[line.id];
      return next;
    });
    if (quantity < 1) {
      revert(line.id, 'quantity');
      fail('Kies een aantal van minstens 1. Wil je niets geven, weiger dan de lijn.');
      return;
    }
    if (quantity === confirmed.current.get(line.id)?.quantity) return;
    const ticket = (sequence.current.get(line.id) ?? 0) + 1;
    sequence.current.set(line.id, ticket);
    begin(line.id);
    const result = await unsentGuard.run(() => setFlesserkeLineQuantityAction(line.id, quantity));
    // Een latere klik is al onderweg: die beslist wat er komt te staan.
    const latest = sequence.current.get(line.id) === ticket;
    if (result === UNSENT) {
      if (latest) revert(line.id, 'quantity');
      finish(line.id, false);
      return;
    }
    if (!result.ok) {
      if (latest) revert(line.id, 'quantity');
      finish(line.id, false);
      fail(result.error);
      return;
    }
    confirmed.current.set(line.id, result.line);
    if (latest) {
      setRows((previous) => ({
        ...previous,
        [line.id]: { ...result.line, lineStatus: previous[line.id]?.lineStatus ?? result.line.lineStatus },
      }));
      setAnnouncement(`${line.itemName}: ${result.line.quantity} toegekend, bewaard.`);
    }
    finish(line.id, true);
  }

  function changeQuantity(line: BoardLine, quantity: number) {
    setRows((previous) => ({ ...previous, [line.id]: { ...previous[line.id], quantity } }));
    const timer = timers.current.get(line.id);
    if (timer) clearTimeout(timer);
    // Een leeg veld terwijl je typt, is nog geen aantal.
    if (quantity < 1) {
      timers.current.delete(line.id);
      setScheduled((previous) => ({ ...previous, [line.id]: true }));
      return;
    }
    setScheduled((previous) => ({ ...previous, [line.id]: true }));
    timers.current.set(
      line.id,
      setTimeout(() => {
        timers.current.delete(line.id);
        void saveQuantity(line, quantity);
      }, QUANTITY_DEBOUNCE_MS)
    );
  }

  /** Bij het verlaten van het aantal: meteen bewaren, niet wachten op de timer. */
  function flushQuantity(line: BoardLine) {
    const timer = timers.current.get(line.id);
    if (timer) clearTimeout(timer);
    timers.current.delete(line.id);
    if (!scheduled[line.id]) return;
    void saveQuantity(line, rows[line.id]?.quantity ?? line.quantity);
  }

  async function saveNote(line: BoardLine) {
    const draft = (notes[line.id] ?? '').trim();
    if (draft === (confirmed.current.get(line.id)?.adminNote ?? line.adminNote ?? '').trim()) return;
    begin(line.id);
    const result = await unsentGuard.run(() => setFlesserkeLineNoteAction(line.id, draft));
    if (result === UNSENT) {
      finish(line.id, false);
      return;
    }
    if (!result.ok) {
      finish(line.id, false);
      fail(result.error);
      return;
    }
    confirmed.current.set(line.id, result.line);
    setRows((previous) => ({ ...previous, [line.id]: { ...previous[line.id], adminNote: result.line.adminNote } }));
    setAnnouncement(`Nota bij ${line.itemName} bewaard.`);
    finish(line.id, true);
  }

  return (
    <>
      <Group labelledBy="lijnen">
        <GroupTitle id="lijnen" title="Flesserke" count={lines.length} />
        <LineList label="Flesserke">
          {current.map((line) => (
            <BoardRow
              key={line.id}
              line={line}
              interactive={interactive}
              open={open}
              out={status === 'PICKED_UP'}
              note={notes[line.id] ?? ''}
              saving={(inflight[line.id] ?? 0) > 0 || Boolean(scheduled[line.id])}
              saved={Boolean(saved[line.id])}
              onDecide={(next) => void decide(line, next)}
              onQuantity={(quantity) => changeQuantity(line, quantity)}
              onQuantityBlur={() => flushQuantity(line)}
              onNote={(value) => setNotes((previous) => ({ ...previous, [line.id]: value }))}
              onNoteFocus={() => setFocusedNote(line.id)}
              onNoteBlur={() => {
                setFocusedNote(null);
                void saveNote(line);
              }}
            />
          ))}
        </LineList>

        {/* Eén plek voor een screenreader: "Jupiler: goedgekeurd, bewaard." */}
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </Group>

      {open ? (
        <Section
          title="Beslissing"
          info={
            <InfoTip label="Wanneer het lid iets ziet">
              <p>
                Elke klik bij een lijn is meteen bewaard. Het lid ziet pas iets na Bevestigen; een lijn die nog open
                staat, gaat dan mee zoals ze staat.
              </p>
            </InfoTip>
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <Decided progress={progress} />
            <div className="flex flex-wrap items-center gap-2.5">
              <ConfirmButton
                reservationId={reservationId}
                lines={current}
                busy={busy}
                disabled={editing}
                onDone={() => router.refresh()}
              />
              <RejectAllButton reservationId={reservationId} disabled={editing} onDone={() => router.refresh()} />
            </div>
          </div>
        </Section>
      ) : null}
    </>
  );
}

/** Hoever het beslissen staat: groen wat meegaat, rood wat geweigerd is. */
function Decided({ progress }: { progress: ReturnType<typeof decisionProgress> }) {
  const width = (count: number) => ({ width: `${progress.total === 0 ? 0 : (count / progress.total) * 100}%` });
  return (
    <div className="grid min-w-0 flex-[1_1_260px] gap-2 sm:max-w-md">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-semibold tabular-nums text-vtk-ink">
          {progress.decided} van {progress.total} beslist
        </span>
        <span className="kit-meta">
          {progress.approved > 0 ? <Meta icon="check">{progress.approved} goedgekeurd</Meta> : null}
          {progress.rejected > 0 ? <Meta icon="close">{progress.rejected} geweigerd</Meta> : null}
          {progress.open > 0 ? <Meta icon="clock">{progress.open} open</Meta> : null}
        </span>
      </div>
      <span className="flex h-1.5 overflow-hidden rounded-full bg-vtk-paper-2" aria-hidden>
        <span className="bg-vtk-success transition-[width] motion-reduce:transition-none" style={width(progress.approved)} />
        <span className="bg-vtk-danger transition-[width] motion-reduce:transition-none" style={width(progress.rejected)} />
      </span>
    </div>
  );
}

type RowLine = BoardLine & LineState;

function BoardRow({
  line,
  interactive,
  open,
  out,
  note,
  saving,
  saved,
  onDecide,
  onQuantity,
  onQuantityBlur,
  onNote,
  onNoteFocus,
  onNoteBlur,
}: {
  line: RowLine;
  interactive: boolean;
  open: boolean;
  /** Staat het nu buiten? */
  out: boolean;
  note: string;
  saving: boolean;
  saved: boolean;
  onDecide: (next: LineStatus) => void;
  onQuantity: (quantity: number) => void;
  onQuantityBlur: () => void;
  onNote: (value: string) => void;
  onNoteFocus: () => void;
  onNoteBlur: () => void;
}) {
  const rejected = line.lineStatus === 'REJECTED';
  const approved = line.lineStatus === 'APPROVED';
  const requested = requestedOf(line);
  const who = `${requested}× ${line.itemName}`;
  const canStep = interactive && !rejected;
  const difference = line.quantity - requested;
  const name = <FlesserkeItemName name={line.itemName} colruytUrl={line.colruytUrl} />;

  return (
    <LineRow
      categoryName={line.categoryName}
      icon="bottle"
      title={
        canStep ? (
          name
        ) : (
          <>
            {rejected ? requested : line.quantity}× {name}
          </>
        )
      }
      struck={rejected}
      tint={open ? (approved ? 'success' : rejected ? 'danger' : undefined) : undefined}
      tags={
        rejected ? (
          <Tag tone="danger">{STATE_WORD.REJECTED}</Tag>
        ) : open ? (
          approved ? (
            <Tag tone="success">{STATE_WORD.APPROVED}</Tag>
          ) : null
        ) : (
          <LineGrantBadge line={line} />
        )
      }
      meta={
        line.detail || line.location || line.expiry ? (
          <>
            {line.detail ? <Meta>{line.detail}</Meta> : null}
            {line.location ? (
              <Meta icon="pin" label="Plaats in de kast">
                {line.location}
              </Meta>
            ) : null}
            {line.expiry ? (
              <Meta icon="alert" tone={line.expiry.tone}>
                {line.expiry.label}
              </Meta>
            ) : null}
          </>
        ) : null
      }
      amount={
        <>
          {canStep ? (
            <GrantedStepper line={line} onQuantity={onQuantity} onBlur={onQuantityBlur} />
          ) : null}
          {open ? (
            <span className="grid gap-1">
              {line.available === null ? null : (
                <LineStock available={line.available} quantity={line.quantity} counts={!rejected} />
              )}
              {!rejected && difference !== 0 ? (
                <Meta>
                  {Math.abs(difference)} {difference < 0 ? 'minder' : 'meer'} dan gevraagd
                </Meta>
              ) : null}
            </span>
          ) : rejected ? null : line.returnedQuantity !== null ? (
            <Meta>
              {line.quantity - line.returnedQuantity} verbruikt, {line.returnedQuantity} terug
            </Meta>
          ) : out ? (
            <Meta>Nog niet terug</Meta>
          ) : null}
        </>
      }
      note={
        interactive ? (
          <LineNote after={<SaveMark saving={saving} saved={saved} />}>
            {/* De naam draagt het product (U6): anders weet een screenreader niet
                bij welke lijn het notaveld hoort. */}
            <input
              type="text"
              aria-label={`Nota voor het lid: ${line.itemName}`}
              value={note}
              maxLength={500}
              onChange={(event) => onNote(event.target.value)}
              onFocus={onNoteFocus}
              onBlur={onNoteBlur}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              placeholder={rejected ? 'Waarom niet?' : 'Nota voor het lid'}
              className={fieldClass}
              data-size="small"
            />
          </LineNote>
        ) : line.adminNote ? (
          <Meta icon="note" label="Nota van Logistiek">
            {line.adminNote}
          </Meta>
        ) : null
      }
      actions={
        interactive ? (
          <>
            <DecisionButton
              icon="check"
              pressed={approved}
              tone="success"
              title={approved ? 'Terug open zetten' : 'Goedkeuren'}
              ariaLabel={`Goedkeuren: ${who}`}
              onClick={() => onDecide(approved ? 'REQUESTED' : 'APPROVED')}
            />
            <DecisionButton
              icon="close"
              pressed={rejected}
              tone="danger"
              title={rejected ? 'Terug open zetten' : 'Weigeren'}
              ariaLabel={`Weigeren: ${who}`}
              onClick={() => onDecide(rejected ? 'REQUESTED' : 'REJECTED')}
            />
          </>
        ) : null
      }
    />
  );
}

/**
 * Het toegekende aantal. Zelfde vorm als `QuantityStepper` uit de kit, maar met
 * een eigen naam voor het veld ("Toegekend aantal") en `onBlur`: wie het veld
 * verlaat, wil niet op de timer wachten.
 */
function GrantedStepper({
  line,
  onQuantity,
  onBlur,
}: {
  line: RowLine;
  onQuantity: (quantity: number) => void;
  onBlur: () => void;
}) {
  return (
    <span className="kit-stepper" data-active="true" onBlur={onBlur}>
      <button
        type="button"
        className="kit-stepper-button"
        onClick={() => onQuantity(Math.max(1, line.quantity - 1))}
        disabled={line.quantity <= 1}
        title="Eén minder"
        aria-label={`Minder: ${line.itemName}`}
      >
        <LogisticsIcon name="minus" className="h-4 w-4" strokeWidth={2.2} />
      </button>
      <QuantityInput
        value={line.quantity}
        max={STEPPER_MAX}
        onChange={onQuantity}
        label={`Toegekend aantal: ${line.itemName}`}
        className="!h-8 !w-12"
      />
      <button
        type="button"
        className="kit-stepper-button"
        onClick={() => onQuantity(Math.min(STEPPER_MAX, line.quantity + 1))}
        title="Eén meer"
        aria-label={`Meer: ${line.itemName}`}
      >
        <LogisticsIcon name="plus" className="h-4 w-4" strokeWidth={2.2} />
      </button>
    </span>
  );
}

/** "Bewaren..." of "Bewaard" per rij; het woord draagt het, niet de kleur. */
function SaveMark({ saving, saved }: { saving: boolean; saved: boolean }) {
  if (saving) return <Meta icon="clock">Bewaren...</Meta>;
  if (saved) return <Meta icon="check">Bewaard</Meta>;
  return null;
}

/**
 * Bevestigen: de beslissing per lijn wordt de beslissing over de aanvraag. Het
 * venster zegt vooraf wat er gebeurt (wat meegaat, wat geweigerd is, wat nog
 * open stond), en vraagt een reden wanneer elke lijn geweigerd is.
 */
function ConfirmButton({
  reservationId,
  lines,
  busy,
  disabled,
  onDone,
}: {
  reservationId: string;
  lines: RowLine[];
  busy: boolean;
  disabled: boolean;
  onDone: () => void;
}) {
  const showToast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const noteId = useId();
  const outcome = confirmOutcome(lines);
  const rejectAll = outcome.kind === 'REJECT';
  const granted = lines.filter((line) => line.lineStatus !== 'REJECTED');
  const refused = lines.filter((line) => line.lineStatus === 'REJECTED');
  const stillOpen = lines.filter((line) => line.lineStatus === 'REQUESTED');

  async function run() {
    if (rejectAll && !note.trim()) {
      setMissing(true);
      return;
    }
    setPending(true);
    const result = await unsentGuard.run(() => confirmFlesserkeRequestAction(reservationId, { note }));
    setPending(false);
    setDialogOpen(false);
    if (result === UNSENT) return;
    if (!result.ok) {
      showToast({ message: result.error, variant: 'error', duration: 0 });
      return;
    }
    showToast({ message: result.message, variant: 'success' });
    setNote('');
    onDone();
  }

  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-2">
        {busy ? (
          <span id={`${noteId}-busy`} className="text-xs text-vtk-muted">
            Even wachten tot alles bewaard is.
          </span>
        ) : null}
        <Button
          type="button"
          variant="primary"
          disabled={busy || disabled || pending || outcome.kind === 'EMPTY'}
          aria-describedby={busy ? `${noteId}-busy` : undefined}
          onClick={() => {
            setMissing(false);
            setDialogOpen(true);
          }}
        >
          Bevestigen
        </Button>
      </span>
      <ConfirmDialog
        open={dialogOpen}
        title={rejectAll ? 'Aanvraag afwijzen?' : 'Aanvraag bevestigen?'}
        confirmLabel={rejectAll ? 'Afwijzen' : 'Bevestigen'}
        cancelLabel="Annuleren"
        destructive={rejectAll}
        pending={pending}
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => void run()}
        description={
          <div className="grid gap-3">
            {rejectAll ? (
              <p>
                Elke lijn is geweigerd, dus de aanvraag wordt afgewezen. Het lid krijgt een mail met de reden.
                Terugdraaien kan daarna onder Rechtzetten.
              </p>
            ) : (
              <>
                <p>
                  De aanvraag wordt goedgekeurd en het lid krijgt een mail met wat het krijgt. Daarna liggen de lijnen
                  vast; wijzigen kan via Aanvraag bewerken.
                </p>
                <ul className="grid gap-1 text-vtk-body">
                  <li>
                    <span className="font-semibold text-vtk-ink">Gaat mee:</span>{' '}
                    {granted.map((line) => `${line.quantity}× ${line.itemName}`).join(', ')}
                  </li>
                  {refused.length > 0 ? (
                    <li>
                      <span className="font-semibold text-vtk-ink">Niet toegekend:</span>{' '}
                      {refused.map((line) => line.itemName).join(', ')}
                    </li>
                  ) : null}
                  {stillOpen.length > 0 ? (
                    <li>
                      <span className="font-semibold text-vtk-ink">Nog open:</span> {stillOpen.length}{' '}
                      {stillOpen.length === 1 ? 'lijn gaat' : 'lijnen gaan'} mee zoals ze staan.
                    </li>
                  ) : null}
                </ul>
              </>
            )}
            <NoteField
              id={noteId}
              label={rejectAll ? 'Reden (verplicht, zichtbaar voor het lid)' : 'Nota voor het lid (optioneel)'}
              placeholder={
                rejectAll ? 'Bv. alles is al vergeven voor die week' : 'Bv. afhalen in de kelder vanaf 17u'
              }
              value={note}
              missing={missing}
              onChange={(value) => {
                setNote(value);
                setMissing(false);
              }}
            />
          </div>
        }
      />
    </>
  );
}

/**
 * De hele aanvraag afwijzen, wat de lijnen ook zeggen ("dubbel ingediend").
 * Onomkeerbaar vanuit dit venster, dus met een bevestiging en een verplichte
 * reden (CLAUDE.md).
 */
function RejectAllButton({
  reservationId,
  disabled,
  onDone,
}: {
  reservationId: string;
  disabled: boolean;
  onDone: () => void;
}) {
  const showToast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const reasonId = useId();

  async function run() {
    if (!reason.trim()) {
      setMissing(true);
      return;
    }
    setPending(true);
    const result = await unsentGuard.run(() => rejectFlesserkeRequestAction(reservationId, reason));
    setPending(false);
    setDialogOpen(false);
    if (result === UNSENT) return;
    if (!result.ok) {
      showToast({ message: result.error, variant: 'error', duration: 0 });
      return;
    }
    showToast({ message: result.message, variant: 'success' });
    setReason('');
    onDone();
  }

  return (
    <>
      <Button
        type="button"
        variant="dangerOutline"
        disabled={disabled || pending}
        onClick={() => {
          setMissing(false);
          setDialogOpen(true);
        }}
      >
        Hele aanvraag afwijzen
      </Button>
      <ConfirmDialog
        open={dialogOpen}
        title="Hele aanvraag afwijzen?"
        confirmLabel="Afwijzen"
        cancelLabel="Annuleren"
        pending={pending}
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => void run()}
        description={
          <div className="grid gap-3">
            <p>
              Elke lijn komt op geweigerd, ook wat je al afvinkte, en de flessen komen meteen vrij voor andere
              aanvragen. Het lid krijgt een mail met de reden. De aanvraag en haar historiek blijven bestaan;
              terugdraaien kan onder Rechtzetten.
            </p>
            <NoteField
              id={reasonId}
              label="Reden (verplicht, zichtbaar voor het lid)"
              placeholder="Bv. dubbel ingediend"
              value={reason}
              missing={missing}
              onChange={(value) => {
                setReason(value);
                setMissing(false);
              }}
            />
          </div>
        }
      />
    </>
  );
}

/** Het tekstveld in de twee vensters, met de fout eraan zodra de reden ontbreekt. */
function NoteField({
  id,
  label,
  placeholder,
  value,
  missing,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  missing: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="kit-field">
      <label htmlFor={id} className="kit-field-label">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={2}
        maxLength={1000}
        aria-invalid={missing || undefined}
        aria-describedby={missing ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={`${fieldClass} ${missing ? '!border-vtk-danger ring-1 ring-vtk-danger' : ''}`}
      />
      {missing ? (
        <p id={`${id}-error`} className="kit-field-error">
          Geef een reden mee; het lid ziet die bij de aanvraag en in de mail.
        </p>
      ) : null}
    </div>
  );
}
