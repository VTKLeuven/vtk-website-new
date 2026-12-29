import type { MaterialListSheet, SheetNote } from '@/lib/material-list';

/**
 * De vorm van een klaarzetlijst op papier (M27), één keer voor beide bladen.
 *
 * `materialListSheet` zegt wát er op het blad staat; dit bestand zegt hoe het
 * gegroepeerd en geschikt wordt: welke secties, welke kolommen in welke
 * volgorde, hoe breed, en wat er bovenaan staat. De afdruk in de browser
 * (`print-sheet.tsx`) en de PDF van de week (`material-list-pdf.ts`) lezen het
 * allebei, zodat ze er ook op papier hetzelfde uitzien.
 *
 * Per regel van links naar rechts: aantal en naam (met de plaats in de loods),
 * dan een brede kolom Notities, dan de vakjes Klaar, Mee en Terug tegen de
 * rechterrand. Die volgorde is een keuze van het team (december 2026): je leest
 * een regel zoals je hem klaarzet, en vinkt rechts af.
 */

/** Maten in millimeter. De browser gebruikt ze als `mm`, de PDF rekent ze om naar punten. */
export const SHEET_MM = {
  pageWidth: 210,
  pageHeight: 297,
  /** De binnenmarge van het blad: de pagina zelf heeft geen marge (geen kop en voet van de browser). */
  marginX: 14,
  marginTop: 12,
  marginBottom: 11,
  /** Kolommen. De naam krijgt wat overblijft. */
  quantity: 13,
  detail: 24,
  notes: 56,
  check: 13,
  /** Terug bij flesserke: een vakje en een lijn voor het aantal ongeopend. */
  checkUnopened: 27,
  /** Een vakje om met de pen aan te kruisen. */
  box: 5,
  /** Een regel is minstens zo hoog: genoeg om erin te schrijven. */
  rowMin: 8.5,
} as const;

/** Breedte van de inhoud tussen de marges: staand, en liggend (het blad van een evenement). */
export const SHEET_CONTENT_MM = SHEET_MM.pageWidth - 2 * SHEET_MM.marginX;
export const SHEET_LANDSCAPE_CONTENT_MM = SHEET_MM.pageHeight - 2 * SHEET_MM.marginX;

/**
 * Een kolombreedte als deel van de inhoud. Op papier is dat precies de maat in
 * millimeter; op een smaller scherm krimpen alle kolommen samen mee, in plaats
 * van dat de naam als enige plaats moet maken.
 */
export function columnPercent(widthMm: number, contentMm: number = SHEET_CONTENT_MM): string {
  return `${((widthMm / contentMm) * 100).toFixed(3)}%`;
}

/**
 * Welke vakjes een sectie heeft (M16): alle drie, Terug met een lijn voor het
 * aantal ongeopend (flesserke), of zonder Terug (Collect&Go, dat komt niet terug
 * in een rek).
 */
export type SheetChecks = 'all' | 'unopened' | 'noReturn';

export const CHECK_LABELS = { prepared: 'Klaar', taken: 'Mee', returned: 'Terug', unopened: 'ongeopend' } as const;

/** Wie een nota schreef, klein voor de tekst in de kolom Notities. */
export const NOTE_BY_LABEL: Record<SheetNote['by'], string> = { lid: 'Lid', logi: 'Logi' };

export const NOTES_LABEL = 'Notities';
export const SHEET_KIND = 'Klaarzetlijst';
export const SIGNATURE_FIELDS = [
  { label: 'Klaargezet door', hint: 'naam' },
  { label: 'Afgehaald door', hint: 'naam en handtekening' },
] as const;

export type SheetSectionRow = {
  id: string;
  /** "8×", of bij Collect&Go "1,2 kg". */
  quantity: string;
  name: string;
  /** De plaats in de loods, de balie van het depot, of de categorie van Collect&Go. */
  detail: string | null;
  notes: SheetNote[];
  /** Al digitaal klaargezet: Klaar staat dan aangevinkt. */
  prepared: boolean;
  /** Al digitaal meegegeven: Mee staat dan aangevinkt. */
  taken: boolean;
};

export type SheetSection = {
  key: string;
  /** De kop boven de tabel: "Materiaal uit de loods". */
  title: string;
  /** Rechts naast de kop, bv. het bestelnummer van Collect&Go. */
  caption: string | null;
  /** Kop van de kolom met de naam. */
  itemLabel: string;
  /** Kop van de kolom `detail`; null wanneer de sectie die kolom niet heeft. */
  detailLabel: string | null;
  checks: SheetChecks;
  rows: SheetSectionRow[];
};

/**
 * De secties van een blad, in de volgorde waarin het team ze klaarzet: de
 * loods, het depot van de provincie, het flesserke en dan per bestelling
 * Collect&Go. Een lege sectie staat er niet, ook niet als kop.
 */
export function sheetSections(sheet: MaterialListSheet): SheetSection[] {
  const sections: SheetSection[] = [];
  const material = (source: 'loods' | 'depot') =>
    sheet.material
      .filter((row) => row.source === source)
      .map((row) => ({
        id: row.id,
        quantity: `${row.quantity}×`,
        name: row.name,
        detail: row.location,
        notes: row.notes,
        prepared: row.prepared,
        taken: row.taken,
      }));

  const loods = material('loods');
  if (loods.length > 0) {
    sections.push({
      key: 'loods',
      title: sheet.owner === 'THEOKOT' ? 'Materiaal van het Theokot' : 'Materiaal uit de loods',
      caption: null,
      itemLabel: 'Materiaal',
      detailLabel: 'Plaats',
      checks: 'all',
      rows: loods,
    });
  }
  const depot = material('depot');
  if (depot.length > 0) {
    sections.push({
      key: 'depot',
      title: 'Depot van de provincie',
      caption: null,
      itemLabel: 'Artikel',
      detailLabel: 'Plaats',
      checks: 'all',
      rows: depot,
    });
  }
  if (sheet.flesserke.length > 0) {
    sections.push({
      key: 'flesserke',
      title: 'Flesserke',
      caption: 'Terug: schrijf erbij hoeveel er ongeopend terugkomt',
      itemLabel: 'Product',
      detailLabel: null,
      checks: 'unopened',
      rows: sheet.flesserke.map((row) => ({
        id: row.id,
        quantity: `${row.quantity}×`,
        name: row.name,
        detail: null,
        notes: row.notes,
        prepared: row.prepared,
        taken: row.taken,
      })),
    });
  }
  for (const order of sheet.collectGo) {
    sections.push({
      key: `collectgo-${order.id}`,
      title: 'Collect&Go',
      caption: order.label,
      itemLabel: 'Product',
      detailLabel: 'Categorie',
      checks: 'noReturn',
      rows: order.rows.map((row) => ({
        id: row.id,
        quantity: row.quantity,
        name: row.name,
        detail: row.category,
        notes: [],
        prepared: false,
        taken: false,
      })),
    });
  }
  return sections;
}

export type SheetFact = {
  label: string;
  value: string;
  /** Over hoeveel van de vier kolommen de cel loopt. */
  span: number;
  /** Een nota van de aanvraag: lopende tekst over de hele breedte. */
  note?: boolean;
};

/** Hoeveel gegevens er naast elkaar staan in de strook bovenaan. */
export const FACT_COLUMNS = 4;

/**
 * De strook met gegevens bovenaan, als rijen van vier: eerst afhalen en
 * terugbrengen (waar het team op werkt), dan wie, waar en wanneer, en de nota's
 * van de aanvraag over de hele breedte. Die nota's staan bovenaan en niet meer
 * onder de tabel: je leest ze voor je begint klaar te zetten. De laatste cel van
 * een onvolledige rij loopt door tot de rand.
 */
export function sheetFactRows(sheet: MaterialListSheet): SheetFact[][] {
  return factRows(
    [{ label: 'Afhalen', value: sheet.pickup }, { label: 'Terugbrengen', value: sheet.returns }, ...sheet.facts],
    sheet.notes
  );
}

/** Gegevens in rijen van vier, en nota's elk over de hele breedte. Ook voor het blad van een evenement. */
export function factRows(
  facts: Array<{ label: string; value: string }>,
  notes: Array<{ label: string; text: string }> = []
): SheetFact[][] {
  const rows: SheetFact[][] = [];
  for (let index = 0; index < facts.length; index += FACT_COLUMNS) {
    const row = facts
      .slice(index, index + FACT_COLUMNS)
      .map((fact) => ({ label: fact.label, value: keepNumbersTogether(fact.value), span: 1 }));
    row[row.length - 1].span += FACT_COLUMNS - row.length;
    rows.push(row);
  }
  for (const note of notes) {
    rows.push([{ label: note.label, value: note.text, span: FACT_COLUMNS, note: true }]);
  }
  return rows;
}

/**
 * Een spatie tussen twee cijfers wordt een vaste spatie: een telefoonnummer
 * ("0470 12 34 56") breekt in een smalle cel anders midden in het nummer af.
 */
export function keepNumbersTogether(value: string): string {
  return value.replace(/(\d) (?=\d)/g, '$1\u00a0');
}

/** "Aanvraag 8F3K2L1Q", onderaan elk blad. */
export function sheetReference(sheet: Pick<MaterialListSheet, 'reference'>): string {
  return `Aanvraag ${sheet.reference}`;
}

/** "Afgedrukt 20/12/2026 14:05": welke versie dit papier is, want het scherm is de waarheid. */
export function printedAtLabel(date: Date): string {
  const text = new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `Afgedrukt ${text.replace(',', '')}`;
}
