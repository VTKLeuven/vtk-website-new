/**
 * De inhoud van een artikel van de provincie zoals de site ze toont: foto's,
 * beschrijving, eigenschappen en downloads, in dezelfde vorm als bij een item
 * van ons (`UitleenItem.photos`, `description`, `properties`, `downloads`).
 * Puur, zonder database: `server.ts` haalt de rijen op en roept dit aan, en de
 * typen zijn ook in een clientcomponent te gebruiken.
 */
import type { LogistiekLocale } from '@/lib/i18n-shared';
import type { ProvincieAttachment, ProvincieProperty } from './parse';

/** Een stuk van de beschrijving: een alinea (regels met een `<br>` ertussen) of een lijst. */
export type ProvincieDescriptionBlock =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; items: Array<{ text: string; depth: number }> };

/** Eigenschappen per onderdeel: bij een gewoon artikel één groep zonder titel. */
export type ProvinciePropertyGroup = {
  title: string | null;
  properties: Array<{ label: string; value: string }>;
};

export type ProvincieDownload = {
  id: string;
  label: string;
  fileName: string;
  sizeBytes: number | null;
  /** Het bestand bij RentMagic: open het in een nieuw tabblad, zonder referrer. */
  url: string;
};

export type ProvincieItemContent = {
  /**
   * De kopieën in onze bucket, in de volgorde van de shop: dezelfde soort key
   * als `UitleenItemPhoto.key`, dus voor `mediaUrl`, `thumbUrl` en
   * `ItemGallery`. Wat nog niet gekopieerd is, staat er niet in.
   */
  photoKeys: string[];
  /**
   * De eerste foto bij RentMagic, enkel zolang er nog geen enkele kopie is
   * (`photoKeys` leeg). Laad ze met `referrerPolicy="no-referrer"`.
   */
  fallbackImageUrl: string | null;
  /** Hoeveel foto's de shop noemt; kan meer zijn dan `photoKeys` tot de sync ze heeft. */
  photoCount: number;
  /** Platte tekst met `\n`, zoals `UitleenItem.description`; nooit HTML. */
  description: string | null;
  /** Dezelfde beschrijving in alinea's en lijsten, om te renderen zonder HTML. */
  descriptionBlocks: ProvincieDescriptionBlock[];
  propertyGroups: ProvinciePropertyGroup[];
  downloads: ProvincieDownload[];
};

/** De kolommen van `ProvincieItem` waar de inhoud uit komt. */
export type ProvincieContentRow = {
  description: string | null;
  imageSources: string[];
  properties: unknown;
  attachments: unknown;
  imageUrl: string | null;
};

const LIST_ITEM = /^( *)- (.*)$/;

/** De beschrijving (`htmlToText`) terug in alinea's en lijsten. */
export function descriptionBlocks(text: string | null): ProvincieDescriptionBlock[] {
  if (!text) return [];
  const blocks: ProvincieDescriptionBlock[] = [];
  let paragraph: string[] = [];
  let list: Array<{ text: string; depth: number }> = [];
  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', lines: paragraph });
    paragraph = [];
  };
  const flushList = () => {
    if (list.length > 0) blocks.push({ kind: 'list', items: list });
    list = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const item = LIST_ITEM.exec(line);
    if (item && item[2].trim()) {
      flushParagraph();
      list.push({ text: item[2].trim(), depth: Math.floor(item[1].length / 2) + 1 });
    } else if (line.trim() === '') {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

const NUMBER_FORMAT: Record<LogistiekLocale, Intl.NumberFormat> = {
  nl: new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 2 }),
  en: new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }),
};

/** Een waarde om te tonen: Ja/Nee (Yes/No), een getal in de taal van de lezer. */
export function formatPropertyValue(value: string | number | boolean, locale: LogistiekLocale): string {
  if (typeof value === 'boolean') {
    if (locale === 'en') return value ? 'Yes' : 'No';
    return value ? 'Ja' : 'Nee';
  }
  if (typeof value === 'number') return NUMBER_FORMAT[locale].format(value);
  return value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `ProvincieItem.properties` lezen zonder op de vorm te vertrouwen. */
export function readProperties(json: unknown): ProvincieProperty[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((row): ProvincieProperty[] => {
    if (!isObject(row) || typeof row.name !== 'string' || !row.name) return [];
    const value = row.value;
    if (typeof value !== 'string' && typeof value !== 'boolean' && !(typeof value === 'number' && Number.isFinite(value))) {
      return [];
    }
    return [{ group: typeof row.group === 'string' && row.group ? row.group : null, name: row.name, value }];
  });
}

/** `ProvincieItem.attachments` lezen zonder op de vorm te vertrouwen. */
export function readAttachments(json: unknown): ProvincieAttachment[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((row): ProvincieAttachment[] => {
    if (!isObject(row)) return [];
    const { id, label, fileName, sizeBytes, url } = row;
    if (typeof url !== 'string' || typeof fileName !== 'string' || typeof id !== 'string') return [];
    return [
      {
        id,
        label: typeof label === 'string' && label ? label : fileName,
        fileName,
        sizeBytes: typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) ? sizeBytes : null,
        url,
      },
    ];
  });
}

/** Opeenvolgende eigenschappen van hetzelfde onderdeel samen, in hun volgorde. */
export function groupProperties(properties: ProvincieProperty[], locale: LogistiekLocale): ProvinciePropertyGroup[] {
  const groups: ProvinciePropertyGroup[] = [];
  for (const property of properties) {
    let group = groups.at(-1);
    if (!group || group.title !== property.group) {
      group = { title: property.group, properties: [] };
      groups.push(group);
    }
    group.properties.push({ label: property.name, value: formatPropertyValue(property.value, locale) });
  }
  return groups;
}

/**
 * De inhoud van één artikel. `stored` geeft per bron de key van de kopie in
 * de bucket (`ProvincieImage`).
 */
export function buildProvincieContent(
  row: ProvincieContentRow,
  stored: ReadonlyMap<string, string>,
  locale: LogistiekLocale
): ProvincieItemContent {
  const photoKeys = row.imageSources.flatMap((source) => {
    const key = stored.get(source);
    return key ? [key] : [];
  });
  return {
    photoKeys,
    fallbackImageUrl: photoKeys.length === 0 ? row.imageUrl : null,
    photoCount: Math.max(row.imageSources.length, row.imageUrl ? 1 : 0),
    description: row.description,
    descriptionBlocks: descriptionBlocks(row.description),
    propertyGroups: groupProperties(readProperties(row.properties), locale),
    downloads: readAttachments(row.attachments),
  };
}
