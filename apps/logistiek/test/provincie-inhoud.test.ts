import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlTableRows, htmlToText } from '@/lib/provincie/html';
import {
  RENTMAGIC_ORIGIN,
  attachmentUrl,
  parseAttachments,
  parseImageSources,
  parseItem,
  parseItemsPage,
  parseProperties,
} from '@/lib/provincie/parse';
import {
  buildProvincieContent,
  descriptionBlocks,
  formatPropertyValue,
  groupProperties,
  readAttachments,
  readProperties,
} from '@/lib/provincie/content';
import {
  IMAGE_LIMITS,
  IMAGE_RETENTION_MS,
  imageKeyFor,
  imagePlan,
  mayDownloadMore,
  referencedSources,
  safeKeySegment,
  vanishedImages,
  type StoredImage,
} from '@/lib/provincie/images';
import { ProvincieFetchError, ProvincieImageRejected, createClient, stopsTheRun, type FetchLike } from '@/lib/provincie/fetch';

/**
 * De inhoud van een artikel van de provincie: beschrijving, eigenschappen,
 * handleidingen en foto's. Op een ingekorte kopie van drie echte artikels
 * (`fixtures/provincie/items-content.json`, 20 december 2026), en zonder ooit
 * hun API te raken.
 */

const fixture = JSON.parse(
  readFileSync(path.join(__dirname, 'fixtures/provincie/items-content.json'), 'utf8')
) as { Collection: Array<Record<string, unknown>> };
const [cube, setOne, setTwo] = fixture.Collection;
const img = (path: string) => `${RENTMAGIC_ORIGIN}${path}`;

describe('htmlToText', () => {
  it('maakt van hun beschrijving platte tekst met regels en een lijst', () => {
    expect(htmlToText(cube.LongDescription)).toBe(
      [
        'Kleine actieve luidspreker met verschillende lijn en micro-ingangen.',
        'Deze luidspreker heeft een ingebouwde versterker.',
        '',
        'Te gebruiken bij:',
        '- geluidsversterking bij multimediaprojectoren',
        '- geluidsversterking bij LCD-schermen',
        '- als geluidsversterking bij laptop of blu-rayspeler',
        '- kleine presentaties en tentoonstellingen',
        '',
        'Deze set omvat toestel + stroomkabel.',
      ].join('\n')
    );
  });

  it('houdt een geneste lijst ingesprongen en laat opmaak en links weg', () => {
    const text = htmlToText(setOne.LongDescription) ?? '';
    expect(text).toContain(
      [
        'Deze set bestaat uit :',
        '- 1 x Bose Accu-luidspreker S1 Pro / S1 Pro +',
        '- 1 x Microfoon Shure SM58',
        '- 1 x kabelkoffer',
        '  - 4 x XLR kabel 10m',
        '  - 2 x eurosnoer 10m',
      ].join('\n')
    );
    // De link naar hun gaffatape blijft tekst, zonder adres.
    expect(text).toContain('Bestel zwarte gaffatape eenvoudig mee met je reservering.');
    expect(text).not.toMatch(/<|href|style=|hsl\(/);
    // `<p>&nbsp;</p>` is geen lege alinea.
    expect(text).not.toMatch(/\n{3,}/);
    expect(htmlToText(setTwo.LongDescription)).toContain('overgang jack=>XLR');
  });

  it('decodeert entiteiten en laat de inhoud van script en style weg', () => {
    expect(
      htmlToText(
        '<p>a <script>alert("x")</script>b<style>p{color:red}</style></p><p title="x>y">c &amp; d &#x1F4A1; &eacute;&euml; &lt;b&gt; &onbekend;</p>'
      )
    ).toBe('a b\n\nc & d \u{1F4A1} \u00e9\u00eb <b> &onbekend;');
    expect(htmlToText('<SCRIPT type="text/javascript">document.write(1)')).toBeNull();
    expect(htmlToText('<!-- verborgen -->zichtbaar<iframe src="x">binnen</iframe>')).toBe('zichtbaar');
    expect(decodeEntities('&#0; &#xD800; &#65;')).toBe('  A');
  });

  it('zet een br om in een nieuwe regel en twee in een witregel', () => {
    expect(htmlToText('een<br>twee<br /><br/>drie')).toBe('een\ntwee\n\ndrie');
    expect(htmlToText('<ul>\n\t<li>&nbsp;&nbsp;&nbsp; ingesprongen</li></ul>')).toBe('- ingesprongen');
    expect(htmlToText('<ol><li>een<li>twee</ol>slot')).toBe('- een\n- twee\n\nslot');
  });

  it('geeft null voor wat geen tekst is, en kapt af op een woordgrens', () => {
    expect(htmlToText(null)).toBeNull();
    expect(htmlToText(12)).toBeNull();
    expect(htmlToText('<p>&nbsp;</p><br>')).toBeNull();
    const long = htmlToText('woord '.repeat(100), 50) ?? '';
    expect(long.length).toBeLessThanOrEqual(51);
    expect(long.endsWith('woord\u2026')).toBe(true);
  });

  it('leest de tabel van een set', () => {
    const table = (setOne.Properties as Array<{ Value: string }>)[0].Value;
    const rows = htmlTableRows(table);
    expect(rows[0]).toEqual([
      'Artikel',
      'Lengte (cm)',
      'Breedte (cm)',
      'Hoogte (cm)',
      'Gewicht (kg)',
      'Vervoersmiddel',
      'Geschikt om buiten te gebruiken',
      'Moeilijkheidsgraad',
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[2][0]).toBe('Kabelkoffer Luidsprekerset Extra');
  });
});

describe('descriptionBlocks', () => {
  it('splitst de tekst in alinea’s en lijsten, met de diepte van een geneste lijst', () => {
    expect(descriptionBlocks('Een\nTwee\n\nLijst:\n- a\n  - b\n- c\n\nSlot')).toEqual([
      { kind: 'paragraph', lines: ['Een', 'Twee'] },
      { kind: 'paragraph', lines: ['Lijst:'] },
      {
        kind: 'list',
        items: [
          { text: 'a', depth: 1 },
          { text: 'b', depth: 2 },
          { text: 'c', depth: 1 },
        ],
      },
      { kind: 'paragraph', lines: ['Slot'] },
    ]);
    expect(descriptionBlocks(null)).toEqual([]);
  });
});

describe('parseProperties', () => {
  it('houdt het type en de volgorde van Ranking', () => {
    expect(parseProperties(cube.Properties)).toEqual([
      { group: null, name: 'Lengte (cm)', value: 25 },
      { group: null, name: 'Breedte (cm)', value: 25 },
      { group: null, name: 'Hoogte (cm)', value: 30 },
      { group: null, name: 'Gewicht (kg)', value: 6 },
      { group: null, name: 'Vervoersmiddel', value: 'Gesloten vervoersmiddel' },
      { group: null, name: 'Geschikt om buiten te gebruiken', value: false },
      { group: null, name: 'Moeilijkheidsgraad', value: '4' },
    ]);
  });

  it('maakt van de tabel van een set eigenschappen per onderdeel', () => {
    const properties = parseProperties(setOne.Properties);
    expect(properties).toHaveLength(14);
    expect(properties[0]).toEqual({
      group: 'Accu-luidspreker (inclusief microfoon en bluetooth-module)',
      name: 'Lengte (cm)',
      value: '45',
    });
    // "Nee" in hun tabel is een boolean, zodat het in het Engels "No" wordt.
    expect(properties.find((p) => p.name === 'Geschikt om buiten te gebruiken')?.value).toBe(false);
    expect(properties.at(-1)).toEqual({ group: 'Kabelkoffer Luidsprekerset Extra', name: 'Moeilijkheidsgraad', value: '2/10' });
  });

  it('zet een eigenschap zonder ranking achteraan en slaat wat geen label of waarde heeft over', () => {
    expect(
      parseProperties([
        { PropertyDefinition: 'Laatste', Value: 'z', Ranking: null },
        { PropertyDefinition: '', Value: 'geen label', Ranking: 1 },
        { PropertyDefinition: 'Leeg', Value: '', Ranking: 2 },
        { PropertyDefinition: 'Uit Values', Value: null, Ranking: 3, Values: [{ Name: 'True' }] },
        { PropertyDefinition: 'Eerste', Value: '<b>vet</b>', Ranking: 0 },
        'kapot',
      ])
    ).toEqual([
      { group: null, name: 'Eerste', value: 'vet' },
      { group: null, name: 'Uit Values', value: true },
      { group: null, name: 'Laatste', value: 'z' },
    ]);
    expect(parseProperties(null)).toEqual([]);
  });

  it('toont Ja/Nee en getallen in de taal van de lezer', () => {
    expect(formatPropertyValue(false, 'nl')).toBe('Nee');
    expect(formatPropertyValue(true, 'en')).toBe('Yes');
    expect(formatPropertyValue(6, 'nl')).toBe('6');
    expect(formatPropertyValue(2.5, 'nl')).toBe('2,5');
    expect(formatPropertyValue(2.5, 'en')).toBe('2.5');
    expect(formatPropertyValue('2/10', 'en')).toBe('2/10');
  });

  it('groepeert per onderdeel, en een gewoon artikel heeft één groep zonder titel', () => {
    expect(groupProperties(parseProperties(cube.Properties), 'en')).toEqual([
      {
        title: null,
        properties: [
          { label: 'Lengte (cm)', value: '25' },
          { label: 'Breedte (cm)', value: '25' },
          { label: 'Hoogte (cm)', value: '30' },
          { label: 'Gewicht (kg)', value: '6' },
          { label: 'Vervoersmiddel', value: 'Gesloten vervoersmiddel' },
          { label: 'Geschikt om buiten te gebruiken', value: 'No' },
          { label: 'Moeilijkheidsgraad', value: '4' },
        ],
      },
    ]);
    const groups = groupProperties(parseProperties(setOne.Properties), 'nl');
    expect(groups.map((group) => group.title)).toEqual([
      'Accu-luidspreker (inclusief microfoon en bluetooth-module)',
      'Kabelkoffer Luidsprekerset Extra',
    ]);
    expect(groups[0].properties).toHaveLength(7);
  });
});

describe('parseAttachments', () => {
  it('linkt naar het gecodeerde bestand bij RentMagic, in de volgorde van Ranking', () => {
    expect(parseAttachments(setOne.ItemAttachments)).toEqual([
      {
        id: '1080',
        label: 'Accu-luidspreker inclusief microfoon en bluetooth-module-handleiding verkort',
        fileName: 'Accu-luidspreker inclusief microfoon en bluetooth-module-handleiding verkort.pdf',
        sizeBytes: 1135624,
        url: img('/Uploads/Item/Accu-luidspreker%20inclusief%20microfoon%20en%20bluetooth-module-handleiding%20verkort.pdf'),
      },
      {
        id: '1079',
        label: 'Bose Pro S1 Handleiding',
        fileName: 'Bose Pro S1 Handleiding.pdf',
        sizeBytes: 1871282,
        url: img('/Uploads/Item/Bose%20Pro%20S1%20Handleiding.pdf'),
      },
      {
        id: '1192',
        label: 'Bose S1 Pro + Handleiding',
        fileName: 'Bose S1 Pro + Handleiding',
        sizeBytes: 1039814,
        url: img('/Uploads/Item/Bose%20S1%20Pro%20+%20Handleiding.pdf'),
      },
    ]);
  });

  it('neemt enkel http(s) op het domein van RentMagic over', () => {
    expect(attachmentUrl({ AttachmentUri: 'javascript:alert(1)' })).toBeNull();
    expect(attachmentUrl({ AttachmentUri: 'https://example.com/x.pdf' })).toBeNull();
    expect(attachmentUrl({ AttachmentUri: '//example.com/x.pdf' })).toBeNull();
    // Geen URI: dan de URL met spaties, die we zelf coderen.
    expect(attachmentUrl({ AttachmentUrl: `${RENTMAGIC_ORIGIN}/Uploads/Item/a b.pdf` })).toBe(
      img('/Uploads/Item/a%20b.pdf')
    );
    expect(
      parseAttachments([
        { ItemAttachmentID: 1, FileName: 'x.pdf', AttachmentUri: 'data:text/html,<script>' },
        { ItemAttachmentID: 2, FileName: 'y.pdf', AttachmentUri: '/Uploads/Item/y.pdf', FileSize: 0 },
        { ItemAttachmentID: 3, FileName: 'dubbel.pdf', AttachmentUri: '/Uploads/Item/y.pdf' },
      ])
    ).toEqual([{ id: '2', label: 'y', fileName: 'y.pdf', sizeBytes: null, url: img('/Uploads/Item/y.pdf') }]);
  });
});

describe('foto’s van een artikel', () => {
  it('neemt alle foto’s over, gecodeerd en zonder dubbels of vreemde domeinen', () => {
    expect(parseImageSources(setOne.Images)).toHaveLength(10);
    expect(parseImageSources(setOne.Images)[0]).toBe(img('/api/v2/shop/compositions/SET%20LS%20ACCU-1/image/i00077'));
    expect(
      parseImageSources(['/a/1', 'https://elders.example/a/2', '/a/1', 3, '  ', '/a/3'])
    ).toEqual([img('/a/1'), img('/a/3')]);
  });

  it('zet alles van een artikel in de geparste rij', () => {
    const page = parseItemsPage(fixture);
    const item = parseItem(page.items[0], { topCategoryId: 1, categories: new Map(), warehouses: ['Leuven'] });
    expect(item?.imageUrl).toBe(img('/api/v2/shop/items/011001/image/i62986'));
    expect(item?.imageSources).toHaveLength(2);
    expect(item?.description).toMatch(/^Kleine actieve luidspreker/);
    expect(item?.properties).toHaveLength(7);
    expect(item?.attachments).toEqual([
      {
        id: '143',
        label: 'Handleiding fabrikant',
        fileName: 'Handleiding fabrikant.pdf',
        sizeBytes: 423492,
        url: img('/Uploads/Item/Handleiding%20fabrikant.pdf'),
      },
    ]);
  });
});

describe('imageKeyFor', () => {
  it('geeft een vaste, volledige key per bron', () => {
    expect(imageKeyFor(img('/api/v2/shop/items/011020/image/i62925'))).toBe('provincie/items/011020/i62925.jpg');
    const set = imageKeyFor(img('/api/v2/shop/compositions/SET%20LS%20ACCU-1/image/i00077'));
    expect(set).toMatch(/^provincie\/compositions\/SET-LS-ACCU-1-[0-9a-f]{8}\/i00077\.jpg$/);
    // Dezelfde bron geeft altijd dezelfde key, in elke omgeving.
    expect(imageKeyFor(img('/api/v2/shop/compositions/SET%20LS%20ACCU-1/image/i00077'))).toBe(set);
    // Twee ID's die gelijk opschonen, krijgen toch twee keys.
    expect(imageKeyFor(img('/api/v2/shop/compositions/SET_LS%20ACCU-1/image/i1'))).not.toBe(
      imageKeyFor(img('/api/v2/shop/compositions/SET%20LS_ACCU-1/image/i1'))
    );
  });

  it('maakt van een onbekend pad een hash, en weigert een ander domein', () => {
    expect(imageKeyFor(img('/elders/foto.png'))).toMatch(/^provincie\/andere\/[0-9a-f]{24}\.jpg$/);
    expect(imageKeyFor(img('/api/v2/shop/items/1/image/i1?w=10'))).toMatch(/^provincie\/andere\//);
    expect(imageKeyFor('https://example.com/api/v2/shop/items/1/image/i1')).toBeNull();
    expect(imageKeyFor('geen url')).toBeNull();
  });

  it('laat geen . of .. als stuk van een key toe', () => {
    for (const raw of ['..', '.', '../forms', 'a/b', '']) {
      const segment = safeKeySegment(raw);
      expect(segment).toMatch(/^[A-Za-z0-9_-]+$/);
    }
    // De URL lost `..` zelf op; wat dan overblijft, herkennen we niet en wordt een hash.
    expect(imageKeyFor(img('/api/v2/shop/items/%2E%2E/image/i1'))).toMatch(/^provincie\/andere\/[0-9a-f]{24}\.jpg$/);
    // Een gecodeerde slash in een ID blijft één stuk.
    expect(imageKeyFor(img('/api/v2/shop/items/a%2F..%2Fforms/image/i1'))).toMatch(
      /^provincie\/items\/a-forms-[0-9a-f]{8}\/i1\.jpg$/
    );
  });
});

describe('imagePlan', () => {
  const now = new Date('2026-12-21T02:00:00Z');
  const row = (source: string, unreferencedSince: Date | null = null): StoredImage => ({
    id: `id-${source}`,
    source,
    key: `provincie/items/x/${source}.jpg`,
    unreferencedSince,
  });

  it('haalt eerst de eerste foto van elk artikel op, en een gedeelde foto één keer', () => {
    expect(referencedSources([['a1', 'deel', 'a3'], ['b1', 'deel'], []])).toEqual(['a1', 'b1', 'deel', 'a3']);
  });

  it('verdeelt in nieuw, gehouden en niet meer genoemd, per bron', () => {
    const plan = imagePlan({
      referenced: referencedSources([['a1', 'deel'], ['b1', 'deel']]),
      stored: [row('a1'), row('deel'), row('weg')],
      now,
    });
    expect(plan.download).toEqual(['b1']);
    expect(plan.kept.map((r) => r.source)).toEqual(['a1', 'deel']);
    expect(plan.unreferenced.map((r) => r.source)).toEqual(['weg']);
    expect(plan.remove).toEqual([]);
  });

  it('houdt een foto die één artikel losliet maar een ander nog noemt', () => {
    const plan = imagePlan({ referenced: referencedSources([['a1'], ['b1', 'deel']]), stored: [row('a1'), row('b1'), row('deel')], now });
    expect(plan.unreferenced).toEqual([]);
    expect(plan.kept).toHaveLength(3);
  });

  it('haalt een foto pas na een week zonder vermelding weg, en vergeet dat als ze terugkomt', () => {
    const day = 24 * 60 * 60 * 1000;
    const recent = row('recent', new Date(now.getTime() - 2 * day));
    const old = row('oud', new Date(now.getTime() - IMAGE_RETENTION_MS));
    const back = row('terug', new Date(now.getTime() - 30 * day));
    const plan = imagePlan({ referenced: ['terug'], stored: [recent, old, back], now });
    expect(plan.remove).toEqual([old]);
    expect(plan.rereferenced).toEqual([back]);
    expect(plan.unreferenced).toEqual([]);
  });

  it('hervat na een plafond zonder iets opnieuw op te halen', () => {
    const referenced = ['f1', 'f2', 'f3', 'f4', 'f5'];
    const limits = { maxDownloads: 2, budgetMs: 60_000 };
    const stored: StoredImage[] = [];
    const rounds: string[][] = [];
    for (let round = 0; round < 3; round += 1) {
      const plan = imagePlan({ referenced, stored, now });
      const fetched: string[] = [];
      for (const source of plan.download) {
        if (!mayDownloadMore({ attempted: fetched.length, startedAt: 0, now: 1, limits })) break;
        fetched.push(source);
        stored.push(row(source));
      }
      rounds.push(fetched);
    }
    expect(rounds).toEqual([['f1', 'f2'], ['f3', 'f4'], ['f5']]);
  });

  it('stopt de knop na een handvol foto’s of 45 seconden', () => {
    expect(mayDownloadMore({ attempted: 29, startedAt: 0, now: 10_000, limits: IMAGE_LIMITS.knop })).toBe(true);
    expect(mayDownloadMore({ attempted: 30, startedAt: 0, now: 10_000, limits: IMAGE_LIMITS.knop })).toBe(false);
    expect(mayDownloadMore({ attempted: 1, startedAt: 0, now: 45_000, limits: IMAGE_LIMITS.knop })).toBe(false);
    expect(IMAGE_LIMITS.nacht.maxDownloads).toBeGreaterThan(1000);
  });

  it('haalt opnieuw op wat uit de bucket verdween, en enkel met een lijst', () => {
    const rows = [row('a'), row('b')];
    expect(vanishedImages(rows, new Set(['provincie/items/x/a.jpg', 'iets/anders']))).toEqual([rows[1]]);
    expect(vanishedImages(rows, null)).toEqual([]);
  });
});

describe('content voor de weergave', () => {
  const parsed = parseItem(parseItemsPage(fixture).items[1], {
    topCategoryId: 1,
    categories: new Map(),
    warehouses: ['Leuven'],
  })!;
  const row = {
    description: parsed.description,
    imageSources: parsed.imageSources,
    properties: JSON.parse(JSON.stringify(parsed.properties)) as unknown,
    attachments: JSON.parse(JSON.stringify(parsed.attachments)) as unknown,
    imageUrl: parsed.imageUrl,
  };

  it('geeft de keys van de kopieën in volgorde, en de foto bij RentMagic enkel zonder kopie', () => {
    const none = buildProvincieContent(row, new Map(), 'nl');
    expect(none.photoKeys).toEqual([]);
    expect(none.fallbackImageUrl).toBe(parsed.imageUrl);
    expect(none.photoCount).toBe(10);

    const stored = new Map([
      [parsed.imageSources[2], 'provincie/items/011020/i63450.jpg'],
      [parsed.imageSources[0], 'provincie/compositions/SET-LS-ACCU-1-abcdef12/i00077.jpg'],
    ]);
    const some = buildProvincieContent(row, stored, 'en');
    expect(some.photoKeys).toEqual(['provincie/compositions/SET-LS-ACCU-1-abcdef12/i00077.jpg', 'provincie/items/011020/i63450.jpg']);
    expect(some.fallbackImageUrl).toBeNull();
    expect(some.downloads).toHaveLength(3);
    expect(some.propertyGroups[0].properties.find((p) => p.label === 'Geschikt om buiten te gebruiken')?.value).toBe('No');
    expect(some.descriptionBlocks.some((block) => block.kind === 'list')).toBe(true);
  });

  it('leest kapotte JSON uit de database als leeg', () => {
    expect(readProperties('x')).toEqual([]);
    expect(readProperties([{ name: 'a', value: { x: 1 } }, { name: 'b', value: 2, group: '' }])).toEqual([
      { group: null, name: 'b', value: 2 },
    ]);
    expect(readAttachments([{ id: '1', fileName: 'a.pdf' }, null])).toEqual([]);
  });
});

describe('een foto ophalen', () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');

  function client(response: () => Response, sleeps: number[] = []) {
    const urls: string[] = [];
    const fetch: FetchLike = async (url) => {
      urls.push(url);
      return response();
    };
    return { urls, sleeps, client: createClient({ fetch, sleep: async (ms) => void sleeps.push(ms), pauseMs: 1500 }) };
  }

  it('wacht de pauze voor elke foto na de eerste aanvraag', async () => {
    const { client: c, sleeps, urls } = client(() => new Response(png, { headers: { 'content-type': 'image/png' } }));
    await c.getImage(img('/api/v2/shop/items/1/image/i1'), 1000);
    await c.getImage(img('/api/v2/shop/items/1/image/i2'), 1000);
    expect(sleeps).toEqual([1500]);
    expect(urls).toHaveLength(2);
    expect(c.requestCount()).toBe(2);
  });

  it('weigert iets wat geen afbeelding is, te groot is of niet bij RentMagic staat', async () => {
    const html = client(() => new Response('<html>', { headers: { 'content-type': 'text/html' } })).client;
    await expect(html.getImage(img('/x'), 1000)).rejects.toMatchObject({ reason: 'type' });
    const svg = client(() => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })).client;
    await expect(svg.getImage(img('/x'), 1000)).rejects.toMatchObject({ reason: 'type' });
    const declared = client(() => new Response(png, { headers: { 'content-type': 'image/png', 'content-length': '5000' } })).client;
    await expect(declared.getImage(img('/x'), 1000)).rejects.toMatchObject({ reason: 'size' });
    const streamed = client(() => new Response(Buffer.alloc(2000), { headers: { 'content-type': 'image/jpeg' } })).client;
    await expect(streamed.getImage(img('/x'), 1000)).rejects.toBeInstanceOf(ProvincieImageRejected);
    const elsewhere = client(() => new Response(png));
    await expect(elsewhere.client.getImage('https://example.com/x.png', 1000)).rejects.toMatchObject({ reason: 'origin' });
    expect(elsewhere.urls).toEqual([]);
  });

  it('ziet een verbinding die wegvalt tijdens het lezen als een storing', async () => {
    const broken = client(
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new Error('socket hang up'));
            },
          }),
          { headers: { 'content-type': 'image/jpeg' } }
        )
    ).client;
    const error = await broken.getImage(img('/x'), 1000).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProvincieFetchError);
    expect(stopsTheRun(error)).toBe(true);
  });

  it('stopt de ronde bij een storing, niet bij één ontbrekende foto', () => {
    expect(stopsTheRun(new ProvincieFetchError('x', null))).toBe(true);
    expect(stopsTheRun(new ProvincieFetchError('x', 429))).toBe(true);
    expect(stopsTheRun(new ProvincieFetchError('x', 503))).toBe(true);
    expect(stopsTheRun(new ProvincieFetchError('x', 404))).toBe(false);
    expect(stopsTheRun(new ProvincieImageRejected('x', 'size'))).toBe(false);
  });
});
