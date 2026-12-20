/**
 * De HTML van de shop van de provincie (`LongDescription`, een tabel in
 * `Properties`) als platte tekst. Puur, zonder DOM.
 *
 * Wat eruit komt, is tekst en nooit HTML: de site rendert ze als tekst, React
 * escapet ze, en niets hiervan gaat ooit door `dangerouslySetInnerHTML`. Een
 * tag die we niet kennen, valt weg met behoud van zijn tekst; de inhoud van
 * `script`, `style` en dergelijke valt helemaal weg. Rare opmaak geeft dus
 * hoogstens rare tekst.
 *
 * De vorm van het resultaat, zoals `UitleenItem.description` (platte tekst,
 * geen Markdown):
 * - `<br>` is een nieuwe regel, een `<p>` of `<div>` een witregel;
 * - een `<li>` is een regel `- ...`, twee spaties dieper per geneste lijst;
 * - entiteiten zijn gedecodeerd, `&nbsp;` is een gewone spatie, en de spaties
 *   waarmee hun editor een lijstje inspringt, zijn weg.
 */

/** Tags waarvan ook de inhoud wegvalt: nooit tekst voor een lezer. */
const DROPPED = 'script|style|noscript|template|iframe|object|embed|svg|math|head|title|textarea|select';
const DROPPED_BLOCK = new RegExp(`<(${DROPPED})\\b(?:"[^"]*"|'[^']*'|[^'">])*>[\\s\\S]*?(?:<\\/\\1\\s*>|$)`, 'gi');
const COMMENT = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>|<\?[^>]*>/g;
/** Een tag, met aanhalingstekens rond attributen (een `>` in een attribuut sluit hem niet). */
const TAG = /<(\/?)([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g;

const PARAGRAPH_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'section',
  'article',
  'header',
  'footer',
  'table',
  'hr',
  'pre',
  'address',
  'figure',
  'dl',
]);
const LINE_TAGS = new Set(['br', 'tr', 'dt', 'dd', 'caption', 'figcaption']);
const LIST_TAGS = new Set(['ul', 'ol']);
const CELL_TAGS = new Set(['td', 'th']);

/**
 * De entiteiten die in een Nederlandstalige tekst voorkomen. Als escape
 * geschreven: zo staat er in deze code geen enkel teken dat je niet ziet.
 */
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  euro: '\u20ac',
  deg: '\u00b0',
  times: '\u00d7',
  divide: '\u00f7',
  plusmn: '\u00b1',
  middot: '\u00b7',
  bull: '\u2022',
  hellip: '\u2026',
  ndash: '\u2013',
  mdash: '\u2014',
  lsquo: '\u2018',
  rsquo: '\u2019',
  sbquo: '\u201a',
  ldquo: '\u201c',
  rdquo: '\u201d',
  bdquo: '\u201e',
  laquo: '\u00ab',
  raquo: '\u00bb',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  micro: '\u00b5',
  sup2: '\u00b2',
  sup3: '\u00b3',
  frac12: '\u00bd',
  frac14: '\u00bc',
  frac34: '\u00be',
  shy: '',
  zwj: '',
  zwnj: '',
  aacute: '\u00e1',
  agrave: '\u00e0',
  acirc: '\u00e2',
  auml: '\u00e4',
  eacute: '\u00e9',
  egrave: '\u00e8',
  ecirc: '\u00ea',
  euml: '\u00eb',
  iacute: '\u00ed',
  igrave: '\u00ec',
  icirc: '\u00ee',
  iuml: '\u00ef',
  oacute: '\u00f3',
  ograve: '\u00f2',
  ocirc: '\u00f4',
  ouml: '\u00f6',
  uacute: '\u00fa',
  ugrave: '\u00f9',
  ucirc: '\u00fb',
  uuml: '\u00fc',
  ccedil: '\u00e7',
  ntilde: '\u00f1',
  szlig: '\u00df',
  Aacute: '\u00c1',
  Agrave: '\u00c0',
  Auml: '\u00c4',
  Eacute: '\u00c9',
  Egrave: '\u00c8',
  Euml: '\u00cb',
  Iuml: '\u00cf',
  Ouml: '\u00d6',
  Uuml: '\u00dc',
  Ccedil: '\u00c7',
};

/** Tekens die we na het decoderen niet doorlaten: stuurtekens, behalve tab en nieuwe regel. */
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** Een stuk tekst tussen twee tags: entiteiten weg, alle witruimte één spatie. */
function inlineText(raw: string): string {
  return decodeEntities(raw)
    .replace(CONTROL, ' ')
    .replace(/[\s\u00a0\u2000-\u200b\u202f\u205f\u3000\ufeff]+/g, ' ');
}

type Line = { text: string; depth: number; item: boolean };

/**
 * HTML naar platte tekst (zie boven). `null` voor wat geen tekst overhoudt.
 * `maxLength` kapt af op een woordgrens, met een beletselteken.
 */
export function htmlToText(html: unknown, maxLength = 5000): string | null {
  if (typeof html !== 'string' || html.trim() === '') return null;
  const source = html.replace(COMMENT, '').replace(DROPPED_BLOCK, '');

  // Regels, met een witregel als aparte lege regel. `depth` is de diepte van
  // de lijst waarin een `- ...`-regel staat.
  const lines: Line[] = [];
  let current: Line = { text: '', depth: 0, item: false };
  const lists: string[] = [];
  let blank = false;

  const flush = () => {
    const text = current.text.trim();
    if (text) {
      if (blank && lines.length > 0) lines.push({ text: '', depth: 0, item: false });
      lines.push({ ...current, text });
      blank = false;
    }
    current = { text: '', depth: lists.length, item: false };
  };
  const paragraph = () => {
    flush();
    blank = true;
  };

  let last = 0;
  for (const match of source.matchAll(TAG)) {
    current.text += inlineText(source.slice(last, match.index));
    last = match.index + match[0].length;
    const closing = match[1] === '/';
    const tag = match[2].toLowerCase();
    if (LIST_TAGS.has(tag)) {
      if (closing) {
        flush();
        lists.pop();
        current.depth = lists.length;
        // Na de buitenste lijst een witregel; binnen een lijst loopt ze door.
        if (lists.length === 0) blank = true;
      } else {
        flush();
        // Een lijst hangt aan de regel erboven ("Deze set bestaat uit:"), ook
        // wanneer die regel een eigen `<p>` was.
        if (lists.length === 0) blank = false;
        lists.push(tag);
        current.depth = lists.length;
      }
    } else if (tag === 'li') {
      flush();
      if (!closing) current = { text: '', depth: Math.max(lists.length, 1), item: true };
    } else if (PARAGRAPH_TAGS.has(tag)) {
      if (lists.length > 0) flush();
      else paragraph();
    } else if (LINE_TAGS.has(tag)) {
      // Twee `<br>` na elkaar zijn een witregel.
      if (tag === 'br' && current.text.trim() === '' && lines.length > 0) blank = true;
      flush();
    } else if (CELL_TAGS.has(tag)) {
      current.text += ' ';
    }
  }
  current.text += inlineText(source.slice(last));
  flush();

  const text = lines
    .map((line) => (line.item ? `${'  '.repeat(Math.max(0, line.depth - 1))}- ${line.text}` : line.text))
    .join('\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return null;
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const space = cut.lastIndexOf(' ');
  return `${(space > maxLength * 0.8 ? cut.slice(0, space) : cut).trimEnd()}\u2026`;
}

/** Eén regel tekst uit een stukje HTML (een cel, een waarde). */
export function htmlToLine(html: unknown, maxLength = 300): string | null {
  const text = htmlToText(html, maxLength);
  if (!text) return null;
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*- /, '').trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Een HTML-tabel als rijen van cellen, elke cel platte tekst. Voor de tabel
 * die een set in `Properties` zet: een rij per onderdeel, een kolom per
 * eigenschap, de eerste rij de koppen.
 */
export function htmlTableRows(html: string): string[][] {
  const source = html.replace(COMMENT, '').replace(DROPPED_BLOCK, '');
  const rows: string[][] = [];
  for (const row of source.matchAll(/<tr\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)(?=<tr\b|<\/table\s*>|$)/gi)) {
    const cells: string[] = [];
    for (const cell of row[1].matchAll(/<t([dh])\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)(?=<t[dh]\b|<\/tr\s*>|$)/gi)) {
      cells.push(htmlToLine(cell[2].replace(/<\/t[dh]\s*>/gi, '')) ?? '');
    }
    if (cells.some((cell) => cell !== '')) rows.push(cells);
  }
  return rows;
}
