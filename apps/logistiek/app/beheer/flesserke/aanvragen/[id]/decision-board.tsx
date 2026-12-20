'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { UitleenReservationStatus } from '@prisma/client';
import { Button, ConfirmDialog } from '@vtk/ui';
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
import { CategoryThumb } from '@/components/category-thumb';
import { FlesserkeItemName } from '@/components/flesserke-item-name';
import { LineGrantBadge } from '@/components/grant-badge';
import { LogisticsIcon } from '@/components/logistics-icon';
import { QuantityInput } from '@/components/quantity-input';
import { confirmOutcome, decisionProgress } from '@/lib/flesserke-decision';
import { requestedOf, type LineStatus } from '@/lib/line-grant';
import { useEditLock } from './edit-lock';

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
 * het aantal, en bovenaan de knoppen voor de hele aanvraag (M26).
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
  teamNote,
  memberNote,
  approvedActions,
  editor,
}: {
  reservationId: string;
  status: UitleenReservationStatus;
  lines: BoardLine[];
  teamNote: string | null;
  memberNote: string | null;
  /** "Markeer als afgehaald" bij een goedgekeurde aanvraag. */
  approvedActions: ReactNode;
  /** "Aanvraag bewerken", zolang dat kan. */
  editor: ReactNode;
}) {
  const router = useRouter();
  const showToast = useToast();
  const { editing } = useEditLock();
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
    <section
      aria-labelledby="lijnen-titel"
      className="flk-board rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h3 id="lijnen-titel" className="min-w-[12rem] flex-1 text-base font-semibold tracking-tight text-vtk-ink">
          {open ? 'Beslissen per lijn' : 'Lijnen'}
        </h3>
        {editor}
        <div className="flex flex-wrap items-center gap-2">
          {open ? (
            <>
              <RejectAllButton reservationId={reservationId} disabled={editing} onDone={() => router.refresh()} />
              <ConfirmButton
                reservationId={reservationId}
                lines={current}
                busy={busy}
                disabled={editing}
                onDone={() => router.refresh()}
              />
            </>
          ) : (
            approvedActions
          )}
        </div>
      </div>
      <Progress progress={progress} open={open} />

      {open ? (
        <p className="mt-3 max-w-2xl text-xs leading-5 text-vtk-muted">
          Elke klik is meteen bewaard. Het lid ziet pas iets na Bevestigen; een lijn die nog open staat, gaat dan mee
          zoals ze staat.
        </p>
      ) : null}

      {memberNote || (!open && teamNote) ? (
        <dl className="mt-4 grid gap-2 text-sm md:grid-cols-2">
          {memberNote ? (
            <div className="rounded-[12px] bg-vtk-paper px-4 py-3">
              <dt className="text-xs font-semibold text-vtk-muted">Nota van het lid</dt>
              <dd className="mt-0.5 text-vtk-body">{memberNote}</dd>
            </div>
          ) : null}
          {!open && teamNote ? (
            <div className="rounded-[12px] bg-vtk-paper px-4 py-3">
              <dt className="text-xs font-semibold text-vtk-muted">Nota van het team</dt>
              <dd className="mt-0.5 text-vtk-body">{teamNote}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <div className="mt-5">
        <div className="flk-head" aria-hidden="true">
          <span>Product</span>
          <span className="text-right">Gevraagd</span>
          <span>Toegekend</span>
          <span>{open ? 'Voorraad' : 'Verbruik'}</span>
          <span className="text-right">Beslissing</span>
        </div>
        <ul className="flk-rows">
          {current.map((line) => (
            <Row
              key={line.id}
              line={line}
              interactive={interactive}
              open={open}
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
        </ul>
      </div>

      {/* Eén plek voor een screenreader: "Jupiler: goedgekeurd, bewaard." */}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}

function Progress({ progress, open }: { progress: ReturnType<typeof decisionProgress>; open: boolean }) {
  const percent = (count: number) => (progress.total === 0 ? 0 : (count / progress.total) * 100);
  return (
    <div className="mt-3 grid gap-2">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        {open ? (
          <span className="font-semibold tabular-nums text-vtk-ink">
            {progress.decided} van {progress.total} beslist
          </span>
        ) : null}
        <Chip tone="success" icon="check" label={`${progress.approved} goedgekeurd`} />
        {progress.rejected > 0 || open ? (
          <Chip tone="danger" icon="close" label={`${progress.rejected} geweigerd`} />
        ) : null}
        {open ? <Chip tone="neutral" icon="clock" label={`${progress.open} open`} /> : null}
      </p>
      {open ? (
        <div className="flk-meter" aria-hidden="true">
          <span data-part="approved" style={{ width: `${percent(progress.approved)}%` }} />
          <span data-part="rejected" style={{ width: `${percent(progress.rejected)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

const CHIP_TONES = {
  success: 'border-vtk-success-line bg-vtk-success-soft text-vtk-success',
  danger: 'border-vtk-danger-line bg-vtk-danger-soft text-vtk-danger',
  neutral: 'border-vtk-navy/15 bg-vtk-paper-2 text-vtk-ink',
} as const;

function Chip({
  tone,
  icon,
  label,
}: {
  tone: keyof typeof CHIP_TONES;
  icon: 'check' | 'close' | 'clock';
  label: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${CHIP_TONES[tone]}`}
    >
      <LogisticsIcon name={icon} className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

type RowLine = BoardLine & LineState;

function Row({
  line,
  interactive,
  open,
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
  const short = line.available !== null && !rejected && line.quantity > line.available;
  const canStep = interactive && !rejected;

  return (
    <li className="flk-row" data-state={line.lineStatus}>
      <div className="flk-row-main">
        <div className="flk-cell flex min-w-0 items-start gap-3" data-col="product">
          <span className="block h-10 w-10 shrink-0 overflow-hidden rounded-[10px]" aria-hidden="true">
            <CategoryThumb categoryName={line.categoryName} />
          </span>
          <span className="min-w-0">
            <span className="flk-label">Product</span>
            <span className={`block font-medium ${rejected ? 'text-vtk-muted line-through' : 'text-vtk-ink'}`}>
              <FlesserkeItemName name={line.itemName} colruytUrl={line.colruytUrl} />
            </span>
            {line.detail || line.location ? (
              <span className="block text-xs text-vtk-muted">
                {[line.detail, line.location ? `ligt in ${line.location}` : null].filter(Boolean).join('; ')}
              </span>
            ) : null}
            {line.expiry ? (
              <span
                className={`mt-1 inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11px] font-semibold ${
                  line.expiry.tone === 'danger'
                    ? 'border-vtk-danger-line bg-vtk-danger-soft text-vtk-danger'
                    : 'border-vtk-warn-line bg-vtk-warn-soft text-vtk-warn'
                }`}
              >
                <LogisticsIcon name="alert" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {line.expiry.label}
              </span>
            ) : null}
          </span>
        </div>

        <div className="flk-cell flk-num text-right text-sm text-vtk-body" data-col="requested">
          <span className="flk-label">Gevraagd</span>
          {requested}
        </div>

        <div className="flk-cell">
          <span className="flk-label">Toegekend</span>
          {canStep ? (
            <span className="flex items-center gap-1.5" onBlur={onQuantityBlur}>
              <button
                type="button"
                onClick={() => onQuantity(Math.max(1, line.quantity - 1))}
                disabled={line.quantity <= 1}
                title="Eén minder"
                aria-label={`Minder: ${line.itemName}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-vtk-navy/25 text-lg font-medium text-vtk-navy transition hover:bg-vtk-navy/5 disabled:opacity-30"
              >
                −
              </button>
              <QuantityInput
                value={line.quantity}
                max={STEPPER_MAX}
                onChange={onQuantity}
                label={`Toegekend aantal: ${line.itemName}`}
              />
              <button
                type="button"
                onClick={() => onQuantity(Math.min(STEPPER_MAX, line.quantity + 1))}
                title="Eén meer"
                aria-label={`Meer: ${line.itemName}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-vtk-navy text-lg font-medium text-vtk-on-emphasis transition hover:bg-vtk-ink disabled:opacity-30"
              >
                +
              </button>
            </span>
          ) : (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <span className={`flk-num font-semibold ${rejected ? 'text-vtk-muted' : 'text-vtk-ink'}`}>
                {rejected ? 0 : line.quantity}
              </span>
              {!rejected && !open ? <LineGrantBadge line={line} /> : null}
            </span>
          )}
          {open && !rejected && line.quantity !== requested ? (
            <span className="mt-1 block text-xs tabular-nums text-vtk-muted">
              {line.quantity < requested ? `${requested - line.quantity} minder` : `${line.quantity - requested} meer`}{' '}
              dan gevraagd
            </span>
          ) : null}
        </div>

        <div className="flk-cell text-sm">
          <span className="flk-label">{open ? 'Voorraad' : 'Verbruik'}</span>
          {open ? (
            line.available === null ? (
              <span className="text-vtk-muted">Onbekend</span>
            ) : rejected ? (
              <span className="text-vtk-muted">{line.available} vrij</span>
            ) : short ? (
              <span className="inline-flex items-center gap-1 font-semibold text-vtk-danger">
                <LogisticsIcon name="alert" className="h-4 w-4 shrink-0" aria-hidden="true" />
                {Math.max(0, line.available)} vrij, {line.quantity - Math.max(0, line.available)} te weinig
              </span>
            ) : (
              <span className="tabular-nums text-vtk-body">{line.available} vrij</span>
            )
          ) : line.returnedQuantity !== null && !rejected ? (
            <span className="tabular-nums text-vtk-body">
              {line.quantity - line.returnedQuantity} verbruikt, {line.returnedQuantity} terug
            </span>
          ) : (
            <span className="text-vtk-muted">{rejected ? 'Ging niet mee' : 'Nog niet terug'}</span>
          )}
        </div>

        <div className="flk-decide">
          <span className="flk-label">Beslissing</span>
          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold ${
              approved ? 'text-vtk-success' : rejected ? 'text-vtk-danger' : 'text-vtk-muted'
            }`}
          >
            {!interactive ? (
              <LogisticsIcon
                name={approved ? 'check' : rejected ? 'close' : 'clock'}
                className="h-4 w-4 shrink-0"
                aria-hidden="true"
              />
            ) : null}
            {STATE_WORD[line.lineStatus]}
          </span>
          {interactive ? (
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
          ) : null}
        </div>
      </div>

      {interactive || line.adminNote ? (
        <div className="flk-row-foot">
          {interactive ? (
            <label className="flex min-w-0 items-center gap-2 text-xs text-vtk-muted">
              <span className="shrink-0 font-semibold text-vtk-ink">Logi:</span>
              {/* De naam draagt het product (U6): anders heet elk notaveld
                  "Logi:" en weet een screenreader niet bij welke lijn. */}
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
                placeholder={rejected ? 'Waarom niet? Het lid ziet dit na Bevestigen.' : 'Bv. nog 4 in de kelder'}
                className="h-8 min-w-0 flex-1 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2.5 text-xs text-vtk-ink"
              />
            </label>
          ) : (
            <p className="text-xs italic text-vtk-body">
              <span className="font-semibold not-italic">Logistiek:</span> {line.adminNote}
            </p>
          )}
          {interactive ? <SaveMark saving={saving} saved={saved} /> : null}
        </div>
      ) : null}
    </li>
  );
}

/** "Bewaren..." of "Bewaard" per rij; het woord draagt het, niet de kleur. */
function SaveMark({ saving, saved }: { saving: boolean; saved: boolean }) {
  if (saving) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-vtk-muted">
        <LogisticsIcon name="clock" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Bewaren...
      </span>
    );
  }
  if (saved) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-vtk-muted">
        <LogisticsIcon name="check" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Bewaard
      </span>
    );
  }
  return <span aria-hidden="true" />;
}

const PRESSED = {
  success: 'border-vtk-success bg-vtk-success text-vtk-surface',
  danger: 'border-vtk-danger bg-vtk-danger text-vtk-surface',
} as const;

const IDLE = {
  success: 'border-vtk-navy/20 bg-vtk-surface text-vtk-ink hover:border-vtk-success hover:text-vtk-success',
  danger: 'border-vtk-navy/20 bg-vtk-surface text-vtk-ink hover:border-vtk-danger hover:text-vtk-danger',
} as const;

/**
 * Goedkeuren of weigeren als icoonknop (CLAUDE.md): `title` is de tooltip,
 * `aria-label` noemt de lijn ("Goedkeuren: 6× Jupiler"), en `aria-pressed`
 * zegt of de lijn zo beslist is. Ingedrukt opnieuw klikken zet ze terug open.
 */
function DecisionButton({
  icon,
  pressed,
  tone,
  title,
  ariaLabel,
  onClick,
}: {
  icon: 'check' | 'close';
  pressed: boolean;
  tone: 'success' | 'danger';
  title: string;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      onClick={onClick}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-navy ${
        pressed ? PRESSED[tone] : IDLE[tone]
      }`}
    >
      <LogisticsIcon name={icon} className="h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
  );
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
          size="sm"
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
            <label htmlFor={noteId} className="grid gap-1">
              <span className="text-vtk-ink">
                {rejectAll ? 'Reden (verplicht, zichtbaar voor het lid)' : 'Nota voor het lid (optioneel)'}
              </span>
              <textarea
                id={noteId}
                value={note}
                rows={2}
                maxLength={1000}
                aria-invalid={missing || undefined}
                aria-describedby={missing ? `${noteId}-error` : undefined}
                onChange={(event) => {
                  setNote(event.target.value);
                  setMissing(false);
                }}
                placeholder={
                  rejectAll ? 'Bv. alles is al vergeven voor die week' : 'Bv. afhalen in de kelder vanaf 17u'
                }
                className={`rounded-lg border bg-vtk-field px-3 py-2 text-sm text-vtk-ink ${
                  missing ? 'border-vtk-danger' : 'border-vtk-navy/15'
                }`}
              />
              {missing ? (
                <span id={`${noteId}-error`} className="text-xs font-semibold text-vtk-danger">
                  Geef een reden mee; het lid ziet die bij de aanvraag en in de mail.
                </span>
              ) : null}
            </label>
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
        variant="ghost"
        size="sm"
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
            <label htmlFor={reasonId} className="grid gap-1">
              <span className="text-vtk-ink">Reden (verplicht, zichtbaar voor het lid)</span>
              <textarea
                id={reasonId}
                value={reason}
                rows={2}
                maxLength={1000}
                aria-invalid={missing || undefined}
                aria-describedby={missing ? `${reasonId}-error` : undefined}
                onChange={(event) => {
                  setReason(event.target.value);
                  setMissing(false);
                }}
                placeholder="Bv. dubbel ingediend"
                className={`rounded-lg border bg-vtk-field px-3 py-2 text-sm text-vtk-ink ${
                  missing ? 'border-vtk-danger' : 'border-vtk-navy/15'
                }`}
              />
              {missing ? (
                <span id={`${reasonId}-error`} className="text-xs font-semibold text-vtk-danger">
                  Geef een reden mee; het lid ziet die bij de aanvraag en in de mail.
                </span>
              ) : null}
            </label>
          </div>
        }
      />
    </>
  );
}
