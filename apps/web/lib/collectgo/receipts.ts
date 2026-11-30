import { brusselsWallClock } from "@/lib/brussels";

/**
 * Wat de site uit het Xtra-profiel leest: de lijst met kastickets, de tekst van
 * één kasticket-PDF en de mail met de verificatiecode. Allemaal puur en getest
 * op echte voorbeelden (`test/fixtures/collectgo/`); het ophalen staat in
 * `xtra.ts`, het PDF-uitlezen in `pdf.ts`.
 */

export type ReceiptListItem = {
  /** Het nummer achter `/receipts/file/`. */
  xtraId: string;
  /** "Receipt_30112026_00h00_454568210", zonder `.pdf`. */
  fileName: string;
  storeName: string;
  /** "2026-11-30", uit de datum in de lijst. */
  date: string;
  totalCents: number;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };

function decode(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
      if (/^#x/i.test(code)) return String.fromCharCode(Number.parseInt(code.slice(2), 16));
      if (code.startsWith("#")) return String.fromCharCode(Number(code.slice(1)));
      return ENTITIES[code.toLowerCase()] ?? all;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** "€ 126,65" of "€ 1.234,56" in centen; null als er geen bedrag in staat. */
export function parseEuroCents(text: string): number | null {
  const match = /(-?)\s*(\d{1,3}(?:[.\s]\d{3})*|\d+)(?:[,.](\d{1,2}))?\s*$/.exec(text.replace(/ /g, " ").replace(/€/g, "").trim());
  if (!match) return null;
  const whole = Number.parseInt(match[2].replace(/[.\s]/g, ""), 10);
  const fraction = match[3] ? Number.parseInt(match[3].padEnd(2, "0"), 10) : 0;
  if (!Number.isFinite(whole)) return null;
  const cents = whole * 100 + fraction;
  return match[1] === "-" ? -cents : cents;
}

/** "30/11/2026" in "2026-11-30"; null als het geen geldige datum is. */
export function parseBelgianDate(text: string): string | null {
  const match = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * De kastickets uit de HTML van `profiel.mijnxtra.be/receipts`. Elk kasticket
 * is een link `/receipts/file/<id>?filename=...` met daarin de winkel, de
 * datum en het bedrag. Een rij die niet volledig te lezen is, valt weg in
 * plaats van met een verzonnen waarde binnen te komen.
 */
export function parseReceiptList(html: string): ReceiptListItem[] {
  const items: ReceiptListItem[] = [];
  const seen = new Set<string>();
  const links = html.matchAll(/<a\b[^>]*href="\/receipts\/file\/(\d+)(?:\?filename=([^"&]*))?[^"]*"[^>]*>([\s\S]*?)<\/a>/g);
  for (const [, xtraId, rawName, inner] of links) {
    if (seen.has(xtraId)) continue;
    const store = /<strong[^>]*>([\s\S]*?)<\/strong>/.exec(inner)?.[1];
    const date = /class="receipt-date"[^>]*>([\s\S]*?)<\/span>/.exec(inner)?.[1];
    const amount = /class="receipt-amount"[^>]*>([\s\S]*?)<\/div>/.exec(inner)?.[1];
    if (!store || !date || !amount) continue;
    const isoDate = parseBelgianDate(decode(date));
    const totalCents = parseEuroCents(decode(amount));
    if (!isoDate || totalCents === null) continue;
    seen.add(xtraId);
    let fileName = `Receipt_${xtraId}`;
    if (rawName) {
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        fileName = rawName;
      }
    }
    items.push({ xtraId, fileName: fileName.replace(/\.pdf$/i, ""), storeName: decode(store), date: isoDate, totalCents });
  }
  return items;
}

/** Eén stuk tekst op een PDF-bladzijde, met de linkerbenedenhoek in punten. */
export type PdfTextItem = { str: string; x: number; y: number };

export type ReceiptPdfFields = {
  orderNumber: string | null;
  ticketNumber: string | null;
  /** Het tijdstip uit "Datum: 30/11/2026 10:47", op de Brusselse klok. */
  purchasedAt: Date | null;
  /** "Te betalen: € 126.65". */
  totalCents: number | null;
  /** Welke velden niet gevonden werden, voor `CollectGoReceipt.parseError`. */
  missing: string[];
};

/**
 * De waarde naast een label rechtsboven op het kasticket. In de PDF staan
 * label en waarde als losse stukken tekst op dezelfde hoogte ("Ordernummer:"
 * op x 424, "42233036" op x 499), en niet altijd in die volgorde in de stroom:
 * de waarde bij "Kasticket:" komt pas na de datum. Daarom op positie, niet op
 * volgorde.
 */
function valueBeside(items: PdfTextItem[], label: RegExp): string | null {
  const labelItem = items.find((item) => label.test(item.str.trim()));
  if (!labelItem) return null;
  const sameLine = items
    .filter((item) => item !== labelItem && Math.abs(item.y - labelItem.y) <= 2.5 && item.x > labelItem.x)
    .sort((a, b) => a.x - b.x);
  const value = sameLine[0]?.str.trim();
  return value || null;
}

/** De velden uit de tekst van een kasticket-PDF (alle bladzijden; de kop staat op elke). */
export function parseReceiptPdf(pages: PdfTextItem[][]): ReceiptPdfFields {
  const first = pages[0] ?? [];
  const orderRaw = valueBeside(first, /^Ordernummer\s*:?$/i);
  const ticketRaw = valueBeside(first, /^Kasticket\s*:?$/i);
  const dateRaw = valueBeside(first, /^Datum\s*:?$/i);
  // "Te betalen:" staat op de laatste bladzijde met producten. Zoek per
  // bladzijde: de hoogte zegt enkel iets binnen één bladzijde, en op dezelfde
  // hoogte van een andere staat een productregel ("5.00").
  let totalRaw: string | null = null;
  for (const page of pages) {
    totalRaw = valueBeside(page, /^Te betalen\s*:?$/i);
    if (totalRaw) break;
  }

  const orderNumber = orderRaw ? normalizeOrderNumber(orderRaw) : null;
  const ticketNumber = ticketRaw && /^\d{1,12}$/.test(ticketRaw) ? ticketRaw : null;

  let purchasedAt: Date | null = null;
  if (dateRaw) {
    const match = /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(dateRaw);
    if (match) {
      const time = `${(match[4] ?? "00").padStart(2, "0")}:${match[5] ?? "00"}`;
      purchasedAt = brusselsWallClock(Number(match[3]), Number(match[2]), Number(match[1]), time);
    }
  }
  const totalCents = totalRaw ? parseEuroCents(totalRaw) : null;

  const missing: string[] = [];
  if (!orderNumber) missing.push("ordernummer");
  if (!ticketNumber) missing.push("kasticketnummer");
  if (!purchasedAt) missing.push("datum");
  if (totalCents === null) missing.push("bedrag");
  return { orderNumber, ticketNumber, purchasedAt, totalCents, missing };
}

/**
 * Een ordernummer zoals iemand het intikt of plakt ("42 292 007", "#42292007")
 * in de vorm waarop gekoppeld wordt: enkel cijfers. Null als het er niet op
 * lijkt. Collect&Go-ordernummers zijn acht cijfers; we laten zes tot twaalf toe,
 * zodat een langer nummer later niet stilletjes geweigerd wordt.
 */
export function normalizeOrderNumber(input: string): string | null {
  const digits = input.replace(/[\s.#-]/g, "");
  return /^\d{6,12}$/.test(digits) ? digits : null;
}

/** De afzender van Xtra, zoals hij in `Reply-To` en `X-Original-From` staat. */
export const XTRA_MAIL_SENDER = "mailxtra.colruytgroup.com";

/**
 * De verificatiecode uit een mail van Xtra, of null als het die mail niet is.
 *
 * De mail komt via de groep Logistiek binnen, dus `From` is
 * `logistiek@vtk.be`; de echte afzender staat in `Reply-To` en
 * `X-Original-From`. Geef daarom alle afzenders mee die de mail noemt. De
 * body is enkel HTML, met de code in een eigen blok onder "Je
 * verificatiecode".
 */
export function parseXtraCodeMail(mail: { subject: string; senders: string[]; html?: string | null; text?: string | null }): string | null {
  if (!/verificatiecode|code de v[ée]rification/i.test(mail.subject)) return null;
  if (!mail.senders.some((sender) => sender.toLowerCase().includes(XTRA_MAIL_SENDER))) return null;
  const body = mail.html ? decode(mail.html.replace(/<style[\s\S]*?<\/style>/gi, " ")) : (mail.text ?? "");
  const afterLabel = /(?:Je verificatiecode|Ton code de v[ée]rification)\D{0,40}?(\d{6})\b/i.exec(body);
  if (afterLabel) return afterLabel[1];
  const codes = body.match(/\b\d{6}\b/g);
  return codes && codes.length === 1 ? codes[0] : null;
}

type GmailLikePart = {
  mimeType?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string };
  parts?: GmailLikePart[];
};

/**
 * Een bericht van de Gmail-API (`format=full`) in de vorm die
 * `parseXtraCodeMail` leest: het onderwerp, elke afzender die de kopregels
 * noemen (`From`, `Reply-To`, `X-Original-From`, `X-Original-Sender`) en het
 * HTML- of tekstdeel, gedecodeerd uit base64url.
 */
export function gmailToCodeMail(message: { internalDate?: string; payload?: GmailLikePart }): {
  subject: string;
  senders: string[];
  html: string | null;
  text: string | null;
  receivedAt: number;
} {
  const headers = message.payload?.headers ?? [];
  const header = (name: string) => headers.filter((entry) => entry.name.toLowerCase() === name).map((entry) => entry.value);
  let html: string | null = null;
  let text: string | null = null;
  const walk = (part: GmailLikePart | undefined) => {
    if (!part) return;
    const data = part.body?.data;
    if (data && part.mimeType === "text/html" && html === null) html = Buffer.from(data, "base64url").toString("utf8");
    if (data && part.mimeType === "text/plain" && text === null) text = Buffer.from(data, "base64url").toString("utf8");
    for (const child of part.parts ?? []) walk(child);
  };
  walk(message.payload);
  return {
    subject: header("subject")[0] ?? "",
    senders: ["from", "reply-to", "x-original-from", "x-original-sender", "sender"].flatMap(header),
    html,
    text,
    receivedAt: Number(message.internalDate ?? 0),
  };
}
