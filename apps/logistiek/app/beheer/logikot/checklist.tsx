'use client';

import {
  useCallback,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { Button, ConfirmDialog } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { markPickedUpAction } from '@/app/actions/beheer';
import { setLogikotAllAction, setLogikotLineAction } from '@/app/actions/beheer/logikot';
import type { ActionResult } from '@/app/actions/uitleen';
import { Facts, IconLink, Meta, Notice, Progress, Quiet, RoundGroup, TextLink } from '@/components/kit';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import {
  isComplete,
  LOGIKOT_CHECKS,
  LOGIKOT_KIND_LABELS,
  sumProgress,
  type CheckProgress,
  type LogikotCheck,
  type LogikotKind,
} from '@/lib/logikot';
import type { CheckView, LogikotLineView, LogikotRequestView } from '@/lib/uitleen-server/logikot';

/**
 * De digitale lijst van Logikot (M28): dezelfde lijnen als het blad aan het
 * rek, om met één hand op een telefoon aan te tikken.
 *
 * - **Eén keuze bovenaan, Klaarzetten of Meegeven.** Eén tik op een rij zet
 *   het vinkje van die keuze, een tweede tik haalt het weg. Twee kleine
 *   vakjes per rij waren op een telefoon aan het rek te klein en te dicht
 *   bij elkaar; zo is de hele rij het doel.
 * - **Optimistisch**, zoals de klaarzetlijst op de aanvraag: een vinkje dat op
 *   de server wacht, voelt als een vinkje dat niet werkte. Faalt het, dan
 *   springt het terug en blijft een rode toast staan.
 * - **Rijen springen niet.** Een aangetikte rij blijft op haar plaats en even
 *   hoog (de regel eronder staat er altijd), zodat de volgende tik niet op een
 *   andere rij landt.
 * - **Twee telefoons zien elkaar**: de lijst ververst bij terugkomen in het
 *   tabblad en om de vijftien seconden zolang ze in beeld is.
 * - Het scherm blijft aan zolang de lijst open is (Wake Lock), en een tik geeft
 *   een korte tril waar de telefoon dat kan; beide stil waar niet.
 */

export type ChecklistRequest = Omit<LogikotRequestView, 'pickupDate'> & {
  /** "za 26 dec., namiddag" */
  pickupLabel: string;
  /** Kan er nog iets aangetikt worden? Zo niet: waarom niet, als zin. */
  lockedReason: string | null;
};

type Change =
  | { type: 'line'; reservationId: string; kind: LogikotKind; id: string; check: LogikotCheck; on: boolean }
  | { type: 'all'; reservationId: string; check: LogikotCheck; on: boolean };

const MODE_LABELS: Record<LogikotCheck, string> = { klaar: 'Klaarzetten', mee: 'Meegeven' };
const DONE_WORD: Record<LogikotCheck, string> = { klaar: 'Klaar', mee: 'Mee' };
const NOT_YET: Record<LogikotCheck, string> = { klaar: 'Nog niet klaar', mee: 'Nog niet mee' };
const KIND_ICONS: Record<LogikotKind, IconName> = { loods: 'material', depot: 'building', flesserke: 'bottle' };
const JUST: Record<LogikotCheck, string> = { klaar: 'net klaargezet', mee: 'net meegegeven' };

/** Hoe vaak de lijst ververst zolang ze in beeld is: genoeg om een tweede telefoon te volgen. */
const REFRESH_MS = 15_000;

function done(label: string | null): CheckView {
  return { done: true, derived: false, label };
}
const NOT_DONE: CheckView = { done: false, derived: false, label: null };

/** Dezelfde regels als `lineCheckUpdate` in `lib/logikot.ts`, op wat het scherm toont. */
function applyToLine(line: LogikotLineView, check: LogikotCheck, on: boolean): LogikotLineView {
  if (check === 'klaar') {
    if (on) return line.klaar.done ? line : { ...line, klaar: done(JUST.klaar) };
    return { ...line, klaar: NOT_DONE, mee: NOT_DONE };
  }
  if (!on) return { ...line, mee: NOT_DONE };
  return {
    ...line,
    mee: line.mee.done ? line.mee : done(JUST.mee),
    klaar: line.klaar.done ? line.klaar : done(JUST.mee),
  };
}

function progressOf(sections: ChecklistRequest['sections']): CheckProgress {
  const lines = sections.flatMap((section) => section.lines);
  return {
    klaar: { done: lines.filter((line) => line.klaar.done).length, total: lines.length },
    mee: { done: lines.filter((line) => line.mee.done).length, total: lines.length },
  };
}

function applyChange(requests: ChecklistRequest[], change: Change): ChecklistRequest[] {
  return requests.map((request) => {
    if (request.id !== change.reservationId) return request;
    const sections = request.sections.map((section) => ({
      ...section,
      lines: section.lines.map((line) =>
        change.type === 'line' && (line.kind !== change.kind || line.id !== change.id)
          ? line
          : applyToLine(line, change.check, change.on)
      ),
    }));
    return { ...request, sections, progress: progressOf(sections) };
  });
}

function subscribeNothing() {
  return () => {};
}

/** Een korte tril bij een tik, een dubbele bij een fout. Stil waar het niet kan (iOS). */
function buzz(kind: 'tick' | 'error') {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  navigator.vibrate(kind === 'tick' ? 12 : [40, 60, 40]);
}

/** Ververst bij terugkomen en om de zoveel tijd, nooit terwijl er een tik onderweg is. */
function useLiveRefresh(refresh: () => void, pendingRef: React.RefObject<number>) {
  useEffect(() => {
    let last = Date.now();
    const maybe = () => {
      if (document.visibilityState !== 'visible' || pendingRef.current > 0) return;
      if (Date.now() - last < 4_000) return;
      last = Date.now();
      refresh();
    };
    const timer = window.setInterval(maybe, REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') maybe();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', maybe);
    window.addEventListener('online', maybe);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', maybe);
      window.removeEventListener('online', maybe);
    };
  }, [refresh, pendingRef]);
}

/**
 * Houdt het scherm aan zolang de lijst in beeld is. Wie aan het rek staat,
 * heeft geen hand vrij om het telkens te ontgrendelen. De browser laat het
 * slot zelf los wanneer het tabblad verdwijnt; bij terugkomen vragen we het
 * opnieuw.
 */
function useWakeLock() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let active = true;
    const request = async () => {
      if (!active || sentinel || document.visibilityState !== 'visible') return;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (!active) {
          void lock.release();
          return;
        }
        sentinel = lock;
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null;
        });
      } catch {
        // Geweigerd (batterijbesparing, geen gebruikersgebaar): dan dimt het scherm gewoon.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void request();
    };
    void request();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release();
      sentinel = null;
    };
  }, []);
}

export function LogikotChecklist({
  title,
  subtitle,
  printHref,
  printLabel,
  requests,
  initialMode,
}: {
  title: string;
  /** `Meta`s: voor wie, door wie, en wanneer het afgehaald wordt. */
  subtitle: ReactNode;
  printHref: string;
  printLabel: string;
  requests: ChecklistRequest[];
  initialMode: LogikotCheck;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [mode, setModeState] = useState<LogikotCheck>(initialMode);
  const [, startTransition] = useTransition();
  const [optimistic, applyOptimistic] = useOptimistic(requests, applyChange);
  const pendingRef = useRef(0);
  const radioName = useId();
  // Waar op de server gerenderd, maar nog niet gehydrateerd: dan doet een tik
  // niets. De e2e wacht op `data-ready` voor ze tikt.
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false);

  const refresh = useCallback(() => router.refresh(), [router]);
  useLiveRefresh(refresh, pendingRef);
  useWakeLock();

  // De keuze in het adres, zodat herladen of terug ze niet vergeet. Zonder
  // navigatie: Next neemt een kale `replaceState` over in zijn router. Geef er
  // niet `history.state` aan mee: daarin staat de eigen markering van Next,
  // en dan slaat de router de sync over en zet hij na de eerstvolgende
  // server action het oude adres terug.
  function setMode(next: LogikotCheck) {
    setModeState(next);
    const url = new URL(window.location.href);
    url.searchParams.set('modus', next);
    window.history.replaceState(null, '', url);
  }

  function run(change: Change, call: () => Promise<ActionResult>, showSuccess: boolean) {
    pendingRef.current += 1;
    startTransition(async () => {
      applyOptimistic(change);
      try {
        const result = await unsentGuard.run(call);
        // Nooit aangekomen: de toast van het vangnet staat er al, en het
        // vinkje springt terug zodra de transitie eindigt.
        if (result === UNSENT) {
          buzz('error');
          return;
        }
        if (!result.ok) {
          buzz('error');
          showToast({ message: result.error, variant: 'error', duration: 0 });
          router.refresh();
        } else if (showSuccess && result.message) {
          showToast({ message: result.message, variant: 'success' });
        }
      } finally {
        pendingRef.current -= 1;
      }
    });
  }

  function toggle(request: ChecklistRequest, line: LogikotLineView) {
    const on = !line[mode].done;
    buzz('tick');
    run(
      { type: 'line', reservationId: request.id, kind: line.kind, id: line.id, check: mode, on },
      () => setLogikotLineAction(line.kind, line.id, mode, on),
      false
    );
  }

  function tickAll(request: ChecklistRequest) {
    buzz('tick');
    run({ type: 'all', reservationId: request.id, check: mode, on: true }, () => setLogikotAllAction(request.id, mode, true), true);
  }

  const total = sumProgress(optimistic.map((request) => request.progress));
  const current = total[mode];
  const percent = current.total > 0 ? Math.round((current.done / current.total) * 100) : 0;
  const multiple = optimistic.length > 1;

  return (
    <div className="grid gap-[22px]" data-ready={hydrated ? '' : undefined}>
      {/* De kop blijft staan terwijl je scrolt: welk evenement, voor wie, wanneer, en hoever. */}
      <div className="sticky top-[var(--vtk-header-height)] z-20 -mx-1 grid gap-2 border-b border-vtk-navy/10 bg-vtk-paper px-1 pb-3 pt-2">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="kit-head-title max-sm:text-xl">{title}</h2>
            <div className="kit-meta mt-1.5">{subtitle}</div>
          </div>
          <RoundGroup>
            {optimistic.length === 1 ? (
              <IconLink icon="box" href={`/beheer/aanvragen/${optimistic[0].id}`} label="Aanvraag openen" />
            ) : null}
            <IconLink icon="print" href={printHref} label={printLabel} />
          </RoundGroup>
        </div>

        <fieldset className="grid grid-cols-2 gap-1 rounded-full border border-vtk-navy/10 bg-vtk-surface p-1">
          <legend className="sr-only">Wat tik je aan</legend>
          {LOGIKOT_CHECKS.map((check) => {
            const active = mode === check;
            const progress = total[check];
            return (
              <label
                key={check}
                className={`flex min-h-12 cursor-pointer select-none items-center justify-center gap-2 rounded-full px-3 text-[15px] font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-vtk-ink ${
                  active ? 'bg-vtk-navy text-vtk-on-emphasis' : 'text-vtk-ink hover:bg-vtk-paper-2'
                }`}
              >
                <input
                  type="radio"
                  name={radioName}
                  value={check}
                  checked={active}
                  onChange={() => setMode(check)}
                  className="sr-only"
                />
                {MODE_LABELS[check]}
                <span className={`text-sm font-normal tabular-nums ${active ? '' : 'text-vtk-muted'}`}>
                  {progress.done}/{progress.total}
                </span>
              </label>
            );
          })}
        </fieldset>

        <div
          role="progressbar"
          aria-label={mode === 'klaar' ? 'Klaargezet' : 'Meegegeven'}
          aria-valuemin={0}
          aria-valuemax={current.total}
          aria-valuenow={current.done}
          aria-valuetext={`${current.done} van ${current.total} ${mode === 'klaar' ? 'klaar' : 'mee'}`}
          className="h-1.5 overflow-hidden rounded-full bg-vtk-paper-2"
        >
          <div
            className="h-full rounded-full bg-vtk-success transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="sr-only" aria-live="polite">
          {current.done} van {current.total} {mode === 'klaar' ? 'klaar' : 'mee'}
        </p>
      </div>

      {optimistic.map((request, index) => (
        <RequestBlock
          key={request.id}
          request={request}
          mode={mode}
          showHead={multiple}
          separated={index > 0}
          onToggle={(line) => toggle(request, line)}
          onTickAll={() => tickAll(request)}
        />
      ))}
    </div>
  );
}

function RequestBlock({
  request,
  mode,
  showHead,
  separated,
  onToggle,
  onTickAll,
}: {
  request: ChecklistRequest;
  mode: LogikotCheck;
  showHead: boolean;
  separated: boolean;
  onToggle: (line: LogikotLineView) => void;
  onTickAll: () => void;
}) {
  const headingId = useId();
  const locked = request.lockedReason !== null;
  const lines = request.sections.flatMap((section) => section.lines);
  const remaining = lines.filter((line) => !line[mode].done).length;

  return (
    <section
      aria-labelledby={headingId}
      className={`grid gap-4 ${separated ? 'border-t border-vtk-navy/15 pt-[22px]' : ''}`}
    >
      {showHead ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <h3 id={headingId} className="kit-title">
              {request.requester}
            </h3>
            <p className="kit-meta mt-1">
              <Meta strong icon="clock" label="Afhalen">
                {request.pickupLabel}
              </Meta>
              <Meta icon="person" label="Aanvrager">
                {request.userName}
              </Meta>
            </p>
          </div>
          <TextLink href={`/beheer/aanvragen/${request.id}`}>Aanvraag openen</TextLink>
        </div>
      ) : (
        <h3 id={headingId} className="sr-only">
          {request.requester}
        </h3>
      )}

      {request.pickedUpLabel ? (
        <Notice size="small" tone="success" icon="check" title={`${request.pickedUpLabel}.`}>
          {request.lockedReason ? ` ${request.lockedReason}` : null}
        </Notice>
      ) : request.lockedReason ? (
        <Notice size="small">{request.lockedReason}</Notice>
      ) : null}

      <RequestFacts request={request} />

      {request.sections.length === 0 ? <Quiet>Er gaat niets mee: elke lijn is niet toegekend.</Quiet> : null}

      {request.sections.map((section) => (
        <div key={section.kind} className="kit-group">
          <div className="kit-group-head">
            <h4 className="kit-group-title">
              <LogisticsIcon name={KIND_ICONS[section.kind]} className="h-4 w-4 self-center" />
              {LOGIKOT_KIND_LABELS[section.kind]}
            </h4>
            <Progress
              value={section.lines.filter((line) => line[mode].done).length}
              total={section.lines.length}
              label={mode === 'klaar' ? 'klaar' : 'mee'}
            />
          </div>
          <ul className="kit-panel">
            {section.lines.map((line) => (
              <CheckRow
                key={`${line.kind}:${line.id}`}
                line={line}
                mode={mode}
                locked={locked}
                onToggle={() => onToggle(line)}
              />
            ))}
          </ul>
        </div>
      ))}

      {request.collectGo.length > 0 ? (
        <div className="kit-group">
          <div className="kit-group-head">
            <h4 className="kit-group-title">
              <LogisticsIcon name="basket" className="h-4 w-4 self-center" />
              Collect&amp;Go
              <span className="kit-group-note">Staat op het blad, zonder vinkjes hier.</span>
            </h4>
          </div>
          <ul className="kit-panel">
            {request.collectGo.map((order) => (
              <li key={order.id} className="px-[18px] py-3.5">
                <p className="kit-block-title">{order.label}</p>
                <ul className="mt-1.5 grid gap-1 text-sm text-vtk-body">
                  {order.rows.map((row) => (
                    <li key={row.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3">
                      <span className="text-right font-semibold tabular-nums text-vtk-ink">{row.quantity}</span>
                      <span>{row.name}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!locked && remaining > 0 ? <TickAllButton mode={mode} lines={lines} remaining={remaining} onConfirm={onTickAll} /> : null}

      {request.status === 'APPROVED' && isComplete(request.progress.mee) ? <PickupPanel request={request} /> : null}
    </section>
  );
}

function RequestFacts({ request }: { request: ChecklistRequest }) {
  return (
    <Facts
      items={[
        request.contact ? { icon: 'phone', label: 'Contact', value: request.contact } : null,
        request.delivery ? { icon: 'van', label: 'Levering', value: request.delivery } : null,
        ...request.notes.map((note) => ({
          icon: 'note' as const,
          label: note.label,
          value: <span className="whitespace-pre-line">{note.text}</span>,
        })),
      ]}
    />
  );
}

function CheckRow({
  line,
  mode,
  locked,
  onToggle,
}: {
  line: LogikotLineView;
  mode: LogikotCheck;
  locked: boolean;
  onToggle: () => void;
}) {
  const state = line[mode];
  const other: LogikotCheck = mode === 'klaar' ? 'mee' : 'klaar';
  const otherState = line[other];

  const body = (
    <>
      <span
        aria-hidden="true"
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition-colors ${
          state.done
            ? 'border-vtk-success bg-vtk-success text-vtk-surface'
            : 'border-vtk-navy/35 bg-vtk-surface text-transparent'
        }`}
      >
        <LogisticsIcon name="check" className="h-5 w-5" strokeWidth={2.6} />
      </span>
      <span className="min-w-[2.6rem] shrink-0 pt-1 text-right text-xl font-bold leading-7 tabular-nums text-vtk-ink">
        {line.quantity}×
      </span>
      <span className="grid min-w-0 flex-1 gap-1 pt-1">
        <span className={`text-base font-semibold leading-7 ${state.done ? 'text-vtk-body' : 'text-vtk-ink'}`}>
          {line.name}
        </span>
        {line.notes.map((note) => (
          <span key={note} className="text-sm text-vtk-body">
            {note}
          </span>
        ))}
        {/* Altijd een regel, ook zonder vinkje: zo wordt een rij niet hoger
            wanneer je ze aantikt, en schuift de volgende niet onder je vinger weg. */}
        <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[13px]">
          {line.location ? (
            <span className="inline-flex items-center gap-1 font-semibold text-vtk-ink">
              <LogisticsIcon name="pin" className="h-3.5 w-3.5 text-vtk-muted" />
              <span className="sr-only">Ligt op </span>
              {line.location}
            </span>
          ) : null}
          <span className={state.done ? 'font-semibold text-vtk-success' : 'text-vtk-muted'}>
            {state.done ? `${DONE_WORD[mode]}${state.label ? `: ${state.label}` : ''}` : NOT_YET[mode]}
          </span>
          <span className={`inline-flex items-center gap-1 ${otherState.done ? 'text-vtk-ink' : 'text-vtk-muted'}`}>
            {otherState.done ? <LogisticsIcon name="check" className="h-3.5 w-3.5" /> : null}
            {otherState.done ? DONE_WORD[other] : NOT_YET[other]}
          </span>
        </span>
      </span>
    </>
  );

  const rowClass = `flex w-full items-start gap-3 px-4 py-3 text-left ${
    state.done ? 'bg-vtk-success-soft' : 'bg-vtk-surface'
  }`;

  if (locked) {
    return (
      <li>
        <div className={rowClass}>{body}</div>
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        aria-pressed={state.done}
        aria-label={`${line.quantity}× ${line.name}: ${DONE_WORD[mode]}`}
        onClick={onToggle}
        className={`${rowClass} min-h-16 cursor-pointer touch-manipulation select-none transition-colors hover:bg-vtk-surface-2 active:bg-vtk-paper-2 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vtk-ink scroll-mt-[calc(var(--vtk-header-height)+11rem)]`}
      >
        {body}
      </button>
    </li>
  );
}

function TickAllButton({
  mode,
  lines,
  remaining,
  onConfirm,
}: {
  mode: LogikotCheck;
  lines: LogikotLineView[];
  remaining: number;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  const alsoReady = mode === 'mee' ? lines.filter((line) => !line.mee.done && !line.klaar.done).length : 0;
  const label = mode === 'klaar' ? 'Alles klaar' : 'Alles mee';
  const word = (count: number) => `${count} ${count === 1 ? 'lijn' : 'lijnen'}`;
  return (
    <>
      <Button type="button" variant="ghost" size="lg" className="w-full" onClick={() => setOpen(true)}>
        {label}
        <span className="font-normal text-vtk-muted">nog {word(remaining)}</span>
      </Button>
      <ConfirmDialog
        open={open}
        title={mode === 'klaar' ? 'Alles op Klaar zetten?' : 'Alles op Mee zetten?'}
        description={
          mode === 'klaar'
            ? `Dit zet de ${word(remaining)} die nog niet klaar ${remaining === 1 ? 'staat' : 'staan'} op Klaar. Wat al klaarstond, houdt wie het klaarzette. Een lijn terugzetten kan door ze opnieuw aan te tikken.`
            : `Dit zet de ${word(remaining)} die nog niet mee ${remaining === 1 ? 'is' : 'zijn'} op Mee${
                alsoReady > 0 ? `, en ${word(alsoReady)} daarvan ook op Klaar` : ''
              }. Wat al aangetikt was, blijft zoals het is. Een lijn terugzetten kan door ze opnieuw aan te tikken.`
        }
        confirmLabel={label}
        cancelLabel="Annuleren"
        destructive={false}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

/**
 * Alles is mee: de volgende stap is de aanvraag als afgehaald markeren, met de
 * actie die er al was. Nooit vanzelf: wie de laatste lijn aantikt, is daarmee
 * niet klaar met de afhaling (een waarborg, een handtekening).
 */
function PickupPanel({ request }: { request: ChecklistRequest }) {
  const router = useRouter();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await unsentGuard.run(() => markPickedUpAction(request.id));
      setOpen(false);
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Gemarkeerd als afgehaald.', variant: 'success' });
        router.refresh();
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  return (
    <div className="grid gap-3">
      <Notice size="small" tone="success" icon="check" title="Alles is mee." />
      {request.paymentNote ? <Notice size="small">{request.paymentNote}.</Notice> : null}
      <Button type="button" size="lg" className="w-full" disabled={pending} onClick={() => setOpen(true)}>
        Markeer als afgehaald
      </Button>
      <ConfirmDialog
        open={open}
        title="Aanvraag als afgehaald markeren?"
        description={`De aanvraag van ${request.requester} (${request.eventName}) gaat naar Afgehaald. Daarna ligt deze lijst vast; terugdraaien kan op de aanvraag.${
          request.paymentNote ? ` Let op: ${request.paymentNote.toLowerCase()}.` : ''
        }`}
        confirmLabel="Markeer als afgehaald"
        cancelLabel="Annuleren"
        destructive={false}
        pending={pending}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
