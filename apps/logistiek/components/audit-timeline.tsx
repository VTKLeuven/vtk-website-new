import {
  RESERVATION_STATUS_LABELS,
  VAN_STATUS_LABELS,
  formatDateTime,
} from '@/lib/uitleen';
import type { UitleenAuditEntry } from '@/lib/uitleen-server';

/**
 * Statuslabel dat bij beide soorten past. De historiek bewaart de status als
 * vrije tekst (materiaal en vervoer hebben elk hun eigen enum), dus we zoeken in
 * beide tabellen en vallen terug op de ruwe waarde.
 */
function statusLabel(status: string): string {
  const known: Record<string, string> = { ...RESERVATION_STATUS_LABELS, ...VAN_STATUS_LABELS };
  return known[status] ?? status;
}

function describe(entry: UitleenAuditEntry): string {
  if (entry.kind === 'STATUS_CHANGED' && entry.toStatus) {
    const from = entry.fromStatus ? `${statusLabel(entry.fromStatus)} → ` : '';
    return `${from}${statusLabel(entry.toStatus)}`;
  }
  if (entry.kind === 'EDITED') return 'Aangepast';
  if (entry.kind === 'PAYMENT_MARKED') return 'Betaling';
  return 'Notitie';
}

/**
 * Wat er met deze aanvraag of rit gebeurd is, oudste eerst.
 *
 * De velden op de aanvraag zelf tonen enkel de huidige toestand; sinds het team
 * een beslissing kan terugdraaien, wil je ook zien dat dat gebeurd is en door wie.
 */
/**
 * Een opmerking bij een aanvraag (M18) als regel in de historiek. Ze komt uit
 * haar eigen tabel en niet uit de auditlog: zo toont de historiek altijd de
 * huidige tekst, en verdwijnt een weggehaalde opmerking ook hier.
 */
export type TimelineNote = {
  id: string;
  createdAt: Date;
  text: string;
  itemName: string | null;
  authorName: string | null;
  visibility: 'TEAM' | 'AANVRAGER';
};

type Row =
  | { kind: 'audit'; at: Date; entry: UitleenAuditEntry }
  | { kind: 'note'; at: Date; note: TimelineNote };

export function AuditTimeline({ entries, notes = [] }: { entries: UitleenAuditEntry[]; notes?: TimelineNote[] }) {
  if (entries.length === 0 && notes.length === 0) return null;
  // Oudste eerst, zoals de auditlog zelf al binnenkomt.
  const rows: Row[] = [
    ...entries.map((entry) => ({ kind: 'audit' as const, at: entry.createdAt, entry })),
    ...notes.map((note) => ({ kind: 'note' as const, at: note.createdAt, note })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    // Ingeklapt (R6): de historiek is er voor wanneer je je afvraagt wie wat
    // wanneer deed, niet voor elke keer dat je een aanvraag opent. Open stond ze
    // de rest van het scherm naar beneden te duwen. Het aantal staat in de
    // samenvatting, zodat je ziet dat er iets te lezen valt zonder te klikken.
    <details className="group rounded-[14px] border border-vtk-navy/10 bg-vtk-surface p-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-vtk-ink [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="inline-block text-vtk-muted transition-transform group-open:rotate-90"
        >
          ▸
        </span>
        Historiek ({rows.length})
      </summary>
      <ol className="mt-3 grid gap-2.5">
        {rows.map((row) =>
          row.kind === 'note' ? (
            <li key={`note-${row.note.id}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 text-sm">
              <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-vtk-navy/40" aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-medium text-vtk-ink">
                  Opmerking{row.note.itemName ? ` over ${row.note.itemName}` : ''}
                  {row.note.visibility === 'AANVRAGER' ? ' (ook voor de aanvrager)' : ''}
                </span>
                <span className="text-vtk-body"> · {row.note.text}</span>
                <span className="block text-xs text-vtk-muted">
                  {formatDateTime(row.note.createdAt)}
                  {row.note.authorName ? ` · ${row.note.authorName}` : ''}
                </span>
              </span>
            </li>
          ) : (
          <li key={row.entry.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 text-sm">
            <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-vtk-yellow" aria-hidden="true" />
            <span className="min-w-0">
              <span className="font-medium text-vtk-ink">{describe(row.entry)}</span>
              {row.entry.note ? <span className="text-vtk-body"> · {row.entry.note}</span> : null}
              <span className="block text-xs text-vtk-muted">
                {formatDateTime(row.entry.createdAt)}
                {row.entry.actor ? ` · ${row.entry.actor.name}` : ''}
              </span>
            </span>
          </li>
          )
        )}
      </ol>
    </details>
  );
}
