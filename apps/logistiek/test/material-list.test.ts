import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { unzipSync, unzlibSync } from 'fflate';
import {
  compareByPickup,
  collectGoSheetOrders,
  materialListRows,
  materialListSheet,
  safeFileName,
  weekOf,
  type MaterialListReservation,
} from '@/lib/material-list';
import { buildWeekDownload, materialListsPdf } from '@/lib/material-list-pdf';
import { keepNumbersTogether, sheetFactRows, sheetSections } from '@/lib/material-list-layout';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

function reservation(overrides: Partial<MaterialListReservation> = {}): MaterialListReservation {
  return {
    id: 'r1',
    eventName: 'Cantus',
    eventLocation: 'Alma 2',
    eventStart: null,
    requesterType: 'INTERN',
    requesterName: null,
    group: { nameNl: 'Cultuur' },
    user: { name: 'Jan Peeters', email: 'jan@example.com' },
    contactName: null,
    contactPhone: '0470 12 34 56',
    pickupDate: day('2026-12-22'),
    returnDate: day('2026-12-23'),
    pickupPart: 'NAMIDDAG',
    returnPart: null,
    memberNote: 'Achteraan in de loods',
    adminNote: null,
    delivery: false,
    deliveryNote: null,
    lines: [
      {
        id: 'l1',
        itemName: 'Statafel',
        quantity: 4,
        note: 'met hoes',
        adminNote: 'twee hoezen kapot',
        lineStatus: 'APPROVED',
        preparedAt: day('2026-12-21'),
        item: { locationShelf: 'Rek B', locationRack: '3' },
      },
      {
        id: 'l2',
        itemName: 'Bar',
        quantity: 1,
        note: null,
        adminNote: null,
        lineStatus: 'REJECTED',
        preparedAt: null,
        item: { locationShelf: null, locationRack: null },
      },
      {
        id: 'l3',
        itemName: 'Tap',
        quantity: 2,
        note: null,
        adminNote: null,
        lineStatus: 'REQUESTED',
        preparedAt: null,
        item: { locationShelf: null, locationRack: null },
      },
    ],
    flesserkeLines: [{ id: 'f1', itemName: 'Cava', quantity: 6 }],
    collectEnGoOrders: [],
    ...overrides,
  };
}

describe('materialListRows', () => {
  it('laat wat niet toegekend is weg en houdt Klaar, nota en plaats bij', () => {
    const rows = materialListRows(reservation());
    expect(rows.material.map((row) => row.name)).toEqual(['Statafel', 'Tap']);
    expect(rows.material[0]).toEqual({
      id: 'l1',
      source: 'loods',
      quantity: 4,
      name: 'Statafel',
      notes: [
        { by: 'lid', text: 'met hoes' },
        { by: 'logi', text: 'twee hoezen kapot' },
      ],
      location: 'Rek B · 3',
      prepared: true,
      taken: false,
    });
    expect(rows.material[1]).toMatchObject({ notes: [], location: null, prepared: false, taken: false });
    expect(rows.flesserke).toEqual([{ id: 'f1', quantity: 6, name: 'Cava', notes: [], prepared: false, taken: false }]);
  });

  it('zet de nota van Logistiek bij een flesserke-lijn in de kolom Notities (M26)', () => {
    const rows = materialListRows(
      reservation({ flesserkeLines: [{ id: 'f1', itemName: 'Cava', quantity: 4, adminNote: 'Nog 4 op voorraad' }] })
    );
    expect(rows.flesserke).toEqual([
      {
        id: 'f1',
        quantity: 4,
        name: 'Cava',
        notes: [{ by: 'logi', text: 'Nog 4 op voorraad' }],
        prepared: false,
        taken: false,
      },
    ]);
  });

  it('vinkt Klaar en Mee aan zoals in Logikot, ook bij het depot en het flesserke (M28)', () => {
    const rows = materialListRows(
      reservation({
        lines: [
          {
            id: 'l1',
            itemName: 'Statafel',
            quantity: 4,
            note: null,
            adminNote: null,
            lineStatus: 'APPROVED',
            preparedAt: day('2026-12-21'),
            takenAt: day('2026-12-22'),
            item: { locationShelf: null, locationRack: null },
          },
        ],
        depotLines: [
          { ...depotLine('d1', 'Podiumelement', 'Leuven'), preparedAt: day('2026-12-21') },
          // Mee zonder Klaar: Klaar staat dan ook aan, zoals op het scherm.
          { ...depotLine('d2', 'Nadarhek', 'Leuven'), takenAt: day('2026-12-22') },
          depotLine('d3', 'Tent', 'Asse'),
        ],
        flesserkeLines: [
          { id: 'f1', itemName: 'Cava', quantity: 6, preparedAt: day('2026-12-21') },
          { id: 'f2', itemName: 'Pils', quantity: 24, takenAt: day('2026-12-22') },
          { id: 'f3', itemName: 'Cola', quantity: 12 },
        ],
      })
    );
    const ticks = (row: { id: string; prepared: boolean; taken: boolean }) => [row.id, row.prepared, row.taken];
    expect(rows.material.map(ticks)).toEqual([
      ['l1', true, true],
      ['d1', true, false],
      ['d2', true, true],
      ['d3', false, false],
    ]);
    expect(rows.flesserke.map(ticks)).toEqual([
      ['f1', true, false],
      ['f2', true, true],
      ['f3', false, false],
    ]);
  });

  it('een afgehaalde aanvraag staat helemaal op Klaar en Mee, ook zonder vinkjes', () => {
    const sheet = materialListSheet(
      reservation({
        status: 'PICKED_UP',
        depotLines: [depotLine('d1', 'Podiumelement', 'Leuven')],
        collectEnGoOrders: [cgOrder('o1', '40288042', [['Chips', 10, null]])],
      })
    );
    const sections = sheetSections(sheet);
    const rows = sections.filter((section) => section.key !== 'collectgo-o1').flatMap((section) => section.rows);
    expect(rows.every((row) => row.prepared && row.taken)).toBe(true);
    // Collect&Go heeft geen vinkjes per lijn: daar blijft het voor de pen.
    expect(sections.find((section) => section.key === 'collectgo-o1')?.rows[0]).toMatchObject({
      prepared: false,
      taken: false,
    });
  });
});

describe('materialListSheet', () => {
  it('zet enkel de ingevulde gegevens op het blad', () => {
    const sheet = materialListSheet(reservation());
    expect(sheet.title).toBe('Cantus');
    expect(sheet.reference).toBe('R1');
    // Het label (Afhalen, Terugbrengen) zet het blad erbij.
    expect(sheet.pickup).toMatch(/^di 22 december 2026 \(namiddag\)$/);
    expect(sheet.returns).toBe('wo 23 december 2026');
    expect(sheet.facts.map((fact) => fact.label)).toEqual(['Namens', 'Aanvrager', 'Locatie', 'Contact']);
    expect(sheet.facts[0].value).toBe('Cultuur');
    expect(sheet.notes).toEqual([{ label: 'Nota van het lid', text: 'Achteraan in de loods' }]);
  });
});

/** Een lijn uit het depot van de provincie (D14). */
function depotLine(id: string, itemName: string, warehouse: string | null, lineStatus: 'APPROVED' | 'REJECTED' = 'APPROVED') {
  return { id, itemName, quantity: 1, note: null, adminNote: warehouse ? null : 'nog te kiezen', lineStatus, warehouse };
}

describe('sheetSections (M27)', () => {
  it('groepeert loods, depot, flesserke en Collect&Go, elk onder een eigen kop', () => {
    const sheet = materialListSheet(
      reservation({
        depotLines: [depotLine('d1', 'Podiumelement', 'Leuven'), depotLine('d2', 'Nadarhek', null), depotLine('d3', 'Tent', 'Asse', 'REJECTED')],
        collectEnGoOrders: [cgOrder('o1', '40288042', [['Chips', 10, null]])],
      })
    );
    const sections = sheetSections(sheet);
    expect(sections.map((section) => section.title)).toEqual([
      'Materiaal uit de loods',
      'Depot van de provincie',
      'Flesserke',
      'Collect&Go',
    ]);
    expect(sections.map((section) => section.checks)).toEqual(['all', 'all', 'unopened', 'noReturn']);
    // Het depot onder zijn eigen kop: geen "(depot provincie)" meer achter de naam, de balie als plaats.
    expect(sections[1].rows).toEqual([
      { id: 'd1', quantity: '1×', name: 'Podiumelement', detail: 'Balie Leuven', notes: [], prepared: false, taken: false },
      {
        id: 'd2',
        quantity: '1×',
        name: 'Nadarhek',
        detail: null,
        notes: [{ by: 'logi', text: 'nog te kiezen' }],
        prepared: false,
        taken: false,
      },
    ]);
    expect(sections[0].rows[0]).toMatchObject({ quantity: '4×', detail: 'Rek B · 3', prepared: true });
    expect(sections[3].caption).toBe('Bestelling 40288042');
  });

  it('laat een lege sectie weg, ook als kop', () => {
    const sheet = materialListSheet(reservation({ lines: [], flesserkeLines: [{ id: 'f1', itemName: 'Cava', quantity: 6 }] }));
    expect(sheetSections(sheet).map((section) => section.key)).toEqual(['flesserke']);
  });
});

describe('sheetFactRows (M27)', () => {
  it('zet afhalen en terugbrengen vooraan, in rijen van vier, en de nota over de hele breedte', () => {
    const rows = sheetFactRows(materialListSheet(reservation()));
    expect(rows.map((row) => row.map((fact) => fact.label))).toEqual([
      ['Afhalen', 'Terugbrengen', 'Namens', 'Aanvrager'],
      ['Locatie', 'Contact'],
      ['Nota van het lid'],
    ]);
    // De laatste cel van een onvolledige rij loopt door tot de rand.
    expect(rows[1].map((fact) => fact.span)).toEqual([1, 3]);
    expect(rows[2][0]).toMatchObject({ span: 4, note: true, value: 'Achteraan in de loods' });
    // Een telefoonnummer breekt niet midden in de cijfers.
    expect(rows[1][1].value).toBe('0470\u00a012\u00a034\u00a056');
  });

  it('houdt enkel cijfers samen', () => {
    expect(keepNumbersTogether('Rek 2 · 3 stuks, 0470 12 34 56')).toBe('Rek 2 · 3 stuks, 0470\u00a012\u00a034\u00a056');
  });
});

/** Een bestelmail van Collect&Go; `receivedAt` bepaalt de volgorde, nieuwste eerst. */
function cgOrder(id: string, reservationNumber: string, lines: Array<[string, number, string | null]>) {
  return {
    id,
    reservationNumber,
    pickupFrom: null,
    lines: lines.map(([productName, quantity, quantityText], index) => ({
      id: `${id}-${index}`,
      category: index === 0 ? 'Dranken' : null,
      productName,
      quantity,
      quantityText,
      unit: quantityText ? ('WEIGHT' as const) : ('PIECE' as const),
    })),
  };
}

describe('collectGoSheetOrders', () => {
  it('zonder gekoppelde bestelling: niets, dus ook geen kop', () => {
    expect(materialListSheet(reservation()).collectGo).toEqual([]);
  });

  it('enkel de nieuwste mail per ordernummer, met aantallen en categorie', () => {
    const orders = collectGoSheetOrders([
      cgOrder('nieuw', '40288042', [
        ['Cola 1,5 l', 6, null],
        ['Kaas', 1, '0,5 kg'],
      ]),
      cgOrder('oud', '040288042', [['Cola 1,5 l', 2, null]]),
    ]);
    expect(orders).toEqual([
      {
        id: 'nieuw',
        label: 'Bestelling 40288042',
        rows: [
          { id: 'nieuw-0', quantity: '6×', name: 'Cola 1,5 l', category: 'Dranken' },
          { id: 'nieuw-1', quantity: '0,5 kg', name: 'Kaas', category: null },
        ],
      },
    ]);
  });

  it('een mail zonder producten komt niet op het blad', () => {
    expect(collectGoSheetOrders([cgOrder('leeg', '40288042', [])])).toEqual([]);
  });

  it('staat los van het flesserke: het telt niet als voorraad', () => {
    const sheet = materialListSheet(
      reservation({ collectEnGoOrders: [cgOrder('o1', '40288042', [['Chips', 10, null]])] })
    );
    expect(sheet.flesserke).toEqual([{ id: 'f1', quantity: 6, name: 'Cava', notes: [], prepared: false, taken: false }]);
    expect(sheet.collectGo.flatMap((order) => order.rows.map((row) => row.name))).toEqual(['Chips']);
  });
});

describe('compareByPickup', () => {
  it('sorteert op dag, dan dagdeel (zonder dagdeel eerst), dan naam', () => {
    const list = [
      reservation({ id: 'a', eventName: 'B', pickupDate: day('2026-12-22'), pickupPart: 'AVOND' }),
      reservation({ id: 'b', eventName: 'A', pickupDate: day('2026-12-22'), pickupPart: 'VOORMIDDAG' }),
      reservation({ id: 'c', eventName: 'Z', pickupDate: day('2026-12-21'), pickupPart: 'AVOND' }),
      reservation({ id: 'd', eventName: 'C', pickupDate: day('2026-12-22'), pickupPart: null }),
    ];
    expect(list.sort(compareByPickup).map((r) => r.id)).toEqual(['c', 'd', 'b', 'a']);
  });
});

describe('weekOf', () => {
  it('geeft maandag tot zondag van gelijk welke dag', () => {
    const { monday, sunday, nextMonday } = weekOf('2026-12-24');
    expect(monday.toISOString().slice(0, 10)).toBe('2026-12-21');
    expect(sunday.toISOString().slice(0, 10)).toBe('2026-12-27');
    expect(nextMonday.toISOString().slice(0, 10)).toBe('2026-12-28');
    expect(weekOf('2026-12-27').monday.toISOString().slice(0, 10)).toBe('2026-12-21');
  });

  it('valt terug op deze week bij een ongeldige waarde', () => {
    const now = new Date('2026-12-19T10:00:00.000Z');
    expect(weekOf('gisteren', now).monday.toISOString().slice(0, 10)).toBe('2026-12-14');
    expect(weekOf(null, now).monday.toISOString().slice(0, 10)).toBe('2026-12-14');
  });
});

describe('safeFileName', () => {
  it('haalt tekens weg die een besturingssysteem weigert', () => {
    expect(safeFileName('Cantus 1/2: "het vervolg"?')).toBe('Cantus 1 2 het vervolg');
    expect(safeFileName('   ')).toBe('lijst');
  });
});

describe('PDF en zip van de week', () => {
  const long = reservation({
    id: 'long',
    eventName: 'Galabal met een heel lange naam die over meer dan één regel loopt 🎉',
    lines: Array.from({ length: 60 }, (_, index) => ({
      id: `x${index}`,
      itemName: `Item ${index} met een naam`,
      quantity: index + 1,
      note: index % 5 === 0 ? 'een nota die wat langer is dan gewoonlijk, zodat ze ook moet afbreken op een tweede regel' : null,
      adminNote: null,
      lineStatus: 'APPROVED' as const,
      preparedAt: null,
      item: { locationShelf: 'Rek A', locationRack: String(index) },
    })),
  });
  const sheets = [materialListSheet(reservation()), materialListSheet(long)];

  it('zet elke aanvraag op een eigen blad en loopt door op een volgend blad', async () => {
    const one = await PDFDocument.load(await materialListsPdf([sheets[0]], 'x'));
    expect(one.getPageCount()).toBe(1);
    const both = await PDFDocument.load(await materialListsPdf(sheets, 'x'));
    expect(both.getPageCount()).toBeGreaterThanOrEqual(3);
  });

  it('nummert de bladen per aanvraag, met een kop en de kolomkoppen op elk volgend blad', async () => {
    const pdf = await materialListsPdf(sheets, 'x', new Date('2026-12-20T13:05:00.000Z'));
    const pages = (await PDFDocument.load(pdf)).getPageCount();
    const text = pdfText(pdf);
    expect(text).toContain('Blad 1 van 1');
    expect(text).toContain(`Blad ${pages - 1} van ${pages - 1}`);
    expect(text).toContain('Afgedrukt 20/12/2026 14:05');
    expect(text).toContain('Aanvraag LONG');
    expect(text).toContain('(vervolg)');
    // Op elk blad van de lange lijst opnieuw de kolomkoppen.
    expect(text.split('\n').filter((line) => line === 'NOTITIES').length).toBeGreaterThanOrEqual(pages);
  });

  it('tekent de kolommen Klaar, Mee en Terug en de regels uit materialListRows', async () => {
    const text = pdfText(await materialListsPdf([sheets[0]], 'x'));
    for (const word of ['KLAAR', 'MEE', 'TERUG', 'ongeopend', 'NOTITIES', 'Statafel', 'twee hoezen kapot', 'Rek B · 3', 'Cava']) {
      expect(text).toContain(word);
    }
    // Wat niet toegekend is, staat ook in de PDF niet.
    expect(text).not.toContain('Bar');
    // Zonder gekoppelde bestelling geen kop Collect&Go.
    expect(text).not.toContain('Collect&Go');
  });

  it('tekent de producten van Collect&Go onder een eigen kop', async () => {
    const sheet = materialListSheet(
      reservation({
        collectEnGoOrders: [cgOrder('o1', '40288042', [['Chips paprika', 10, null], ['Kaas', 1, '0,5 kg']])],
      })
    );
    const text = pdfText(await materialListsPdf([sheet], 'x'));
    for (const word of ['Collect&Go', 'Bestelling 40288042', 'PRODUCT', 'CATEGORIE', 'Chips paprika', '10×', '0,5 kg', 'Dranken']) {
      expect(text).toContain(word);
    }
  });

  it('zet het item links, dan Notities, dan de vakjes tegen de rechterrand (M27)', async () => {
    const runs = pdfRuns(await materialListsPdf([sheets[0]], 'x'));
    const head = (label: string) => {
      const run = runs.find((candidate) => candidate.text === label);
      expect(run, label).toBeDefined();
      return run!;
    };
    const order = ['AANTAL', 'MATERIAAL', 'PLAATS', 'NOTITIES', 'KLAAR', 'MEE', 'TERUG'].map(head);
    // Allemaal op dezelfde kopregel, en van links naar rechts in die volgorde.
    expect(new Set(order.map((run) => run.y.toFixed(1))).size).toBe(1);
    for (let index = 1; index < order.length; index += 1) {
      expect(order[index].x).toBeGreaterThan(order[index - 1].x);
    }
    // Terug is de laatste kolom (13 mm) voor de rechtermarge (14 mm) van een A4 van 595 punt.
    const mm = 72 / 25.4;
    expect(595.28 - 14 * mm - head('TERUG').x).toBeLessThan(13 * mm);
    // De nota staat in de kolom Notities, met wie ze schreef ervoor.
    const notesX = head('NOTITIES').x;
    for (const [label, text] of [
      ['LID', 'met hoes'],
      ['LOGI', 'twee hoezen kapot'],
    ]) {
      const by = head(label);
      const note = head(text);
      expect(by.x).toBeGreaterThanOrEqual(notesX - 0.01);
      expect(note.x).toBeGreaterThan(by.x);
      expect(note.x).toBeLessThan(head('KLAAR').x);
      expect(note.y).toBeCloseTo(by.y, 1);
    }
    // De naam staat links van de nota, op dezelfde regel als het aantal.
    expect(head('Statafel').x).toBeLessThan(notesX);
    expect(head('4×').y).toBeCloseTo(head('Statafel').y, 1);
  });

  it('PDF: één bestand met alle lijsten', async () => {
    const download = await buildWeekDownload(sheets, 'PDF', 'materiaallijsten-2026-12-21', 'x');
    expect(download.contentType).toBe('application/pdf');
    expect(download.fileName).toBe('materiaallijsten-2026-12-21.pdf');
    expect(Buffer.from(download.body.slice(0, 5)).toString()).toBe('%PDF-');
  });

  it('ZIP: een PDF per aanvraag, in de volgorde van de stapel', async () => {
    const download = await buildWeekDownload(sheets, 'ZIP', 'materiaallijsten-2026-12-21', 'x');
    expect(download.contentType).toBe('application/zip');
    const files = unzipSync(download.body);
    expect(Object.keys(files).sort()).toEqual([
      '01 Cantus.pdf',
      '02 Galabal met een heel lange naam die over meer dan één regel loopt 🎉.pdf',
    ]);
    expect((await PDFDocument.load(files['01 Cantus.pdf'])).getPageCount()).toBe(1);
  });

  it('BOTH: de samengevoegde PDF plus de losse in een map', async () => {
    const download = await buildWeekDownload(sheets, 'BOTH', 'materiaallijsten-2026-12-21', 'x');
    const files = unzipSync(download.body);
    const names = Object.keys(files).sort();
    expect(names[0]).toBe('materiaallijsten-2026-12-21.pdf');
    expect(names.filter((name) => name.startsWith('per aanvraag/'))).toHaveLength(2);
    const merged = await PDFDocument.load(files['materiaallijsten-2026-12-21.pdf']);
    const single = await PDFDocument.load(files['per aanvraag/01 Cantus.pdf']);
    const singleLong = await PDFDocument.load(files[names[2]]);
    expect(merged.getPageCount()).toBe(single.getPageCount() + singleLong.getPageCount());
  });
});

/** De tekst van alle content streams: pdf-lib schrijft ze gecomprimeerd, als hex. */
function pdfText(bytes: Uint8Array): string {
  return pdfRuns(bytes)
    .map((run) => run.text)
    .join('\n');
}

/** Elk stuk tekst met zijn plaats op de pagina (`1 0 0 1 x y Tm` van pdf-lib). */
function pdfRuns(bytes: Uint8Array): Array<{ text: string; x: number; y: number }> {
  const raw = Buffer.from(bytes).toString('latin1');
  const out: Array<{ text: string; x: number; y: number }> = [];
  const re = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) {
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    try {
      const content = Buffer.from(unzlibSync(bytes.subarray(start, end))).toString('latin1');
      for (const run of content.matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm\s*<([0-9A-Fa-f]+)> Tj/g)) {
        out.push({ x: Number(run[1]), y: Number(run[2]), text: Buffer.from(run[3], 'hex').toString('latin1') });
      }
    } catch {
      // Geen content stream (een font of een objectstroom).
    }
  }
  return out;
}
