import {
  RESERVATION_STATUS_LABELS,
  VAN_STATUS_LABELS,
  formatDateTime,
} from '@/lib/uitleen';
import { FoldGroup } from '@/components/kit';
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
    return entry.fromStatus
      ? `Van ${statusLabel(entry.fromStatus).toLowerCase()} naar ${statusLabel(entry.toStatus).toLowerCase()}`
      : statusLabel(entry.toStatus);
  }
  if (entry.kind === 'EDITED') return 'Aangepast';
  if (entry.kind === 'PAYMENT_MARKED') return 'Betaling';
  return 'Notitie';
}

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

/**
 * Wat er met deze aanvraag of rit gebeurd is, oudste eerst.
 *
 * De velden op de aanvraag zelf tonen enkel de huidige toestand; sinds het team
 * een beslissing kan terugdraaien, wil je ook zien dat dat gebeurd is en door wie.
 *
 * Ingeklapt (R6) en zonder kaart eromheen: de historiek is er voor wanneer je je
 * afvraagt wie wat wanneer deed, niet voor elke keer dat je een aanvraag opent.
 */
export function AuditTimeline({ entries, notes = [] }: { entries: UitleenAuditEntry[]; notes?: TimelineNote[] }) {
  if (entries.length === 0 && notes.length === 0) return null;
  const rows: Row[] = [
    ...entries.map((entry) => ({ kind: 'audit' as const, at: entry.createdAt, entry })),
    ...notes.map((note) => ({ kind: 'note' as const, at: note.createdAt, note })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    <FoldGroup title="Historiek" count={rows.length}>
      <ol className="kit-timeline">
        {rows.map((row) => {
          const [key, what, text, who] =
            row.kind === 'note'
              ? [
                  `note-${row.note.id}`,
                  `Opmerking${row.note.itemName ? ` over ${row.note.itemName}` : ''}${row.note.visibility === 'AANVRAGER' ? ' (ook voor de aanvrager)' : ''}`,
                  row.note.text,
                  row.note.authorName,
                ]
              : [row.entry.id, describe(row.entry), row.entry.note, row.entry.actor?.name];
          return (
            <li key={key}>
              <span className={`kit-dot${row.kind === 'note' ? '' : ' kit-dot-end'}`} aria-hidden />
              <span className="text-[13.5px]">
                <span className="font-semibold text-vtk-ink">{what}</span>
                <span className="ml-2 text-[12.5px] tabular-nums text-vtk-muted">
                  {formatDateTime(row.at)}
                  {who ? `, ${who}` : ''}
                </span>
                {text ? <span className="block whitespace-pre-line text-vtk-body">{text}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </FoldGroup>
  );
}
