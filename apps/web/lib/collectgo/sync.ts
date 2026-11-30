import "server-only";

import { prisma } from "@vtk/db";
import { newStorageKey, putObject } from "@vtk/storage";
import {
  getCollectGoConfig,
  getConnectionState,
  PENDING_LOGIN_TTL_MS,
  saveConnectionState,
  withConnectionLock,
  type ConnectionState,
} from "./connection";
import type { CookieJar } from "./jar";
import { codeMailSource, waitForXtraCode } from "./mailCode";
import { receiptPdfText } from "./pdf";
import { parseReceiptList, parseReceiptPdf } from "./receipts";
import { xtraRoute } from "./transport";
import { continueLogin, downloadReceiptPdf, openReceipts, submitLoginCode, type LoginOptions, type LoginOutcome } from "./xtra";

/**
 * De kastickets van Xtra naar de site halen, en de sessie levend houden.
 *
 * De achtergrondtaak (`/api/background/maintenance`, elke vijf minuten) roept
 * `syncCollectGoIfDue` aan; die doet om de zes uur een ronde. Een ronde opent
 * de lijst, haalt elk nieuw kasticket op (PDF naar `bonnetjes/collectgo/`) en
 * leest er ordernummer, kasticketnummer, datum en bedrag uit.
 *
 * Is de sessie verlopen, dan meldt de ronde zelf opnieuw aan zolang dat zonder
 * mens kan: met de blijvende sessie bij Xtra en de code die naar
 * `transport@vtk.be` gaat (gelezen uit de mailbox). Vraagt Xtra het
 * wachtwoord, dan stopt ze en zegt het scherm dat een beheerder moet aanmelden.
 * Een sms laat de site nooit vertrekken, ook niet met een beheerder erbij (zie
 * `xtra.ts`). Elke aanvraag naar Xtra loopt langs de relay (`transport.ts`);
 * zonder relay doet een ronde niets.
 */

export const KASTICKET_PREFIX = "bonnetjes/collectgo";

export const NO_ROUTE_MESSAGE =
  "Er is geen relay ingesteld (PRICE_BROWSER_PROXY of COLLECTGO_PROXY). Rechtstreeks vanaf de server praat de site niet met Xtra.";
/**
 * Hoe vaak de achtergrondtaak een ronde doet. Niet vaker: Xtra vraagt voor de
 * kastickets na ongeveer een uur opnieuw een bevestiging, en elke bevestiging
 * is een mail "XTRA: Je verificatiecode" aan transport@vtk.be, die via de groep
 * Logistiek bij mensen landt. Om het halfuur waren dat er twintig per dag; een
 * kasticket dat een paar uur later binnenkomt, stoort niemand.
 */
const SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Per ronde hoogstens zoveel nieuwe kastickets: de eerste ronde vindt er een honderdtal. */
const MAX_NEW_PER_ROUND = 50;
/**
 * Pauze tussen twee PDF's. Wie ze vlak na elkaar vraagt, krijgt van Xtra af en
 * toe een 500 voor een kasticket dat een minuut later gewoon komt.
 */
const PDF_PAUSE_MS = 1_000;
/** Zoveel mislukte PDF's na elkaar, en de ronde stopt: dan remt Xtra af. */
const MAX_FAILURES_IN_A_ROW = 3;
/** Hoelang een ronde Xtra mag vasthouden, inclusief wachten op de mailcode. */
const LOCK_TTL_MS = 5 * 60 * 1000;

export type SyncResult = {
  status: ConnectionState["status"];
  imported: number;
  /** Nog op te halen na deze ronde (de volgende ronde neemt ze mee). */
  remaining: number;
  error: string | null;
};

type ImportResult = { jar: CookieJar; imported: number; remaining: number; expired: boolean; errors: string[] };

/** Elk kasticket uit de lijst dat de site nog niet heeft, binnenhalen. */
async function importNewReceipts(jar: CookieJar, html: string): Promise<ImportResult> {
  const listed = parseReceiptList(html);
  const known = new Set(
    (await prisma.collectGoReceipt.findMany({ where: { xtraId: { in: listed.map((item) => item.xtraId) } }, select: { xtraId: true } })).map(
      (row) => row.xtraId,
    ),
  );
  // Oudste eerst, zodat een onderbroken eerste ronde geen gat in het midden laat.
  const fresh = listed.filter((item) => !known.has(item.xtraId)).reverse();
  let current = jar;
  let imported = 0;
  let failuresInARow = 0;
  const errors: string[] = [];
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  for (const [index, item] of fresh.slice(0, MAX_NEW_PER_ROUND).entries()) {
    if (index > 0) await pause(PDF_PAUSE_MS);
    let pdf = await downloadReceiptPdf(current, item.xtraId, item.fileName);
    current = pdf.jar;
    if (pdf.kind === "error") {
      // Eén keer opnieuw, na een langere pauze.
      await pause(PDF_PAUSE_MS * 4);
      pdf = await downloadReceiptPdf(current, item.xtraId, item.fileName);
      current = pdf.jar;
    }
    if (pdf.kind === "expired") {
      return { jar: current, imported, remaining: fresh.length - imported, expired: true, errors };
    }
    if (pdf.kind === "error") {
      errors.push(pdf.message);
      failuresInARow += 1;
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        errors.push("Xtra weigerde meerdere kastickets na elkaar; de volgende ronde gaat verder.");
        break;
      }
      continue;
    }
    failuresInARow = 0;
    let fields: ReturnType<typeof parseReceiptPdf> | null = null;
    try {
      fields = parseReceiptPdf(await receiptPdfText(pdf.bytes));
    } catch (error) {
      console.error("[collectgo] PDF uitlezen mislukt:", item.xtraId, error);
    }
    const key = newStorageKey(KASTICKET_PREFIX, "kasticket.pdf");
    await putObject(key, pdf.bytes, "application/pdf");
    await prisma.collectGoReceipt.create({
      data: {
        xtraId: item.xtraId,
        storeName: item.storeName,
        receiptDate: new Date(`${item.date}T00:00:00Z`),
        purchasedAt: fields?.purchasedAt ?? null,
        // De lijst is de bron voor het bedrag; de PDF bevestigt het enkel.
        totalCents: item.totalCents,
        orderNumber: fields?.orderNumber ?? null,
        ticketNumber: fields?.ticketNumber ?? null,
        pdfKey: key,
        pdfName: `${item.fileName}.pdf`,
        parseError: fields
          ? [
              fields.missing.length ? `Niet gevonden op de PDF: ${fields.missing.join(", ")}.` : null,
              fields.totalCents !== null && fields.totalCents !== item.totalCents
                ? `Het bedrag op de PDF (${(fields.totalCents / 100).toFixed(2)}) verschilt van dat in de lijst.`
                : null,
            ]
              .filter(Boolean)
              .join(" ") || null
          : "De PDF kon niet gelezen worden.",
      },
    });
    imported += 1;
  }
  return { jar: current, imported, remaining: Math.max(0, fresh.length - imported), expired: false, errors };
}

function loginMessage(outcome: Exclude<LoginOutcome, { kind: "done" } | { kind: "code" }>): string {
  if (outcome.kind === "human") {
    return outcome.reason === "password"
      ? "Xtra vraagt opnieuw het wachtwoord. Meld aan in je eigen browser en neem de sessie over op het tabblad Verbinding."
      : "Xtra wilde een sms-code naar de telefoon van het account sturen. De site laat die nooit vertrekken: de aanmelding stopte hier en er is geen sms verstuurd. Probeer later opnieuw; Xtra vraagt een sms enkel wanneer een aanmelding er verdacht uitziet.";
  }
  return outcome.message;
}

/**
 * Wat er gebeurt na een aanmelding (of een poging): de toestand bijwerken en,
 * als de kastickets open zijn, meteen importeren.
 */
async function settle(state: ConnectionState, outcome: LoginOutcome, now: number): Promise<SyncResult> {
  state.jar = outcome.jar;
  if (outcome.kind === "done") {
    state.status = "CONNECTED";
    state.pending = null;
    state.lastLoginAt = now;
    return importInto(state, outcome.html, now);
  }
  if (outcome.kind === "code") {
    state.status = "WAITING_FOR_CODE";
    state.pending = { settings: outcome.settings, requestedAt: now };
    state.lastError = null;
    await saveConnectionState(state);
    return { status: state.status, imported: 0, remaining: 0, error: null };
  }
  state.status = "NEEDS_LOGIN";
  state.pending = null;
  state.lastError = loginMessage(outcome);
  await saveConnectionState(state);
  return { status: state.status, imported: 0, remaining: 0, error: state.lastError };
}

async function importInto(state: ConnectionState, html: string, now: number): Promise<SyncResult> {
  const result = await importNewReceipts(state.jar, html);
  state.jar = result.jar;
  state.lastSyncAt = now;
  state.lastImported = result.imported;
  if (result.expired) {
    state.status = "NEEDS_LOGIN";
    state.lastError = "De sessie bij Xtra verliep tijdens het ophalen.";
  } else {
    state.status = "CONNECTED";
    state.lastSyncOkAt = now;
    state.lastError = result.errors.length ? result.errors.slice(0, 3).join(" ") : null;
  }
  await saveConnectionState(state);
  return { status: state.status, imported: result.imported, remaining: result.remaining, error: state.lastError };
}

async function loginOptions(allowPassword: boolean): Promise<LoginOptions> {
  const config = await getCollectGoConfig();
  return { email: config.email, password: config.password, allowPassword };
}

/**
 * Eén ronde. Met `human` kijkt een beheerder mee: die kan de mailcode intikken
 * als de site ze niet vond, en (met `allowPassword`) mag het wachtwoord
 * ingetikt worden. Zonder `human` enkel wat vanzelf gaat. Een sms nooit.
 */
async function runRound(human: boolean, allowPassword = human): Promise<SyncResult> {
  const now = Date.now();
  const state = await getConnectionState();
  const options = await loginOptions(allowPassword);
  state.lastSyncAt = now;

  if (!xtraRoute()) {
    state.lastError = NO_ROUTE_MESSAGE;
    await saveConnectionState(state);
    return { status: state.status, imported: 0, remaining: 0, error: state.lastError };
  }

  let landing;
  try {
    landing = await openReceipts(state.jar);
  } catch (error) {
    state.lastError = `Xtra was niet bereikbaar: ${error instanceof Error ? error.message : String(error)}`;
    await saveConnectionState(state);
    return { status: state.status, imported: 0, remaining: 0, error: state.lastError };
  }
  state.jar = landing.jar;
  if (landing.kind === "receipts") return importInto(state, landing.html, now);

  // De sessie is weg. Zonder mens enkel verder als de mailcode vanzelf leesbaar is.
  if (!human) {
    if (!(await codeMailSource()) || !options.email) {
      state.status = state.lastLoginAt ? "NEEDS_LOGIN" : "NOT_CONNECTED";
      state.lastError = state.lastLoginAt ? "De sessie bij Xtra is verlopen. Meld opnieuw aan op het tabblad Verbinding." : null;
      await saveConnectionState(state);
      return { status: state.status, imported: 0, remaining: 0, error: state.lastError };
    }
    state.lastAutoLoginAt = now;
  }

  let outcome = await continueLogin(landing, options);
  if (outcome.kind === "code") {
    // De code staat binnen enkele seconden in de mailbox; lees ze zelf.
    const mailed = await waitForXtraCode(now, human ? 45_000 : 90_000);
    if (mailed.code) {
      const next = await submitLoginCode(outcome.jar, { settings: outcome.settings }, mailed.code, options);
      outcome = next.kind === "wrongCode" ? { kind: "error", message: next.message, jar: next.jar } : next;
    } else if (!human) {
      // Niemand om ze in te tikken. De sessie zelf is niet weg, enkel deze
      // bevestiging liep mis (de mail kwam te laat, Google haperde): de
      // volgende ronde probeert het opnieuw, zonder dat iemand iets moet doen.
      state.jar = outcome.jar;
      state.lastError = mailed.problem ?? "De verificatiecode van Xtra kwam niet op tijd binnen; de volgende ronde probeert het opnieuw.";
      await saveConnectionState(state);
      return { status: state.status, imported: 0, remaining: 0, error: state.lastError };
    } else if (mailed.problem) {
      // De beheerder typt de code dan zelf in; zeg wel waarom het niet vanzelf ging.
      const result = await settle(state, outcome, now);
      state.lastError = mailed.problem;
      await saveConnectionState(state);
      return result;
    }
  }
  return settle(state, outcome, now);
}

/** Voor de achtergrondtaak: om de zes uur, en niet terwijl er op een code gewacht wordt. */
export async function syncCollectGoIfDue(now: Date): Promise<SyncResult | { skipped: string }> {
  const state = await getConnectionState();
  if (state.status === "NOT_CONNECTED" && state.jar.length === 0) return { skipped: "niet verbonden" };
  // Wacht een aanmelding op een code van een mens, dan laten we ze staan: een
  // nieuwe ronde zou een nieuwe code vragen en de oude ongeldig maken.
  if (state.status === "WAITING_FOR_CODE") return { skipped: "wacht op een code" };
  // Vroeg Xtra het wachtwoord of wilde het een sms sturen, dan helpt opnieuw proberen niet; pas
  // na een aanmelding door een beheerder gaat het verder.
  if (state.status === "NEEDS_LOGIN") return { skipped: "aanmelden nodig" };
  if (state.lastSyncAt && now.getTime() - state.lastSyncAt < SYNC_INTERVAL_MS) return { skipped: "nog niet aan de beurt" };
  const locked = await withConnectionLock(LOCK_TTL_MS, () => runRound(false));
  return locked.ok ? locked.value : { skipped: "er loopt al een ronde" };
}

export type ManualResult = SyncResult | { busy: true };

/** "Nu synchroniseren" en "Aanmelden" op het tabblad Verbinding. */
export async function syncCollectGoNow(): Promise<ManualResult> {
  const locked = await withConnectionLock(LOCK_TTL_MS, () => runRound(true));
  return locked.ok ? locked.value : { busy: true };
}

/** De code uit de mail, ingetikt door een beheerder als de site de mailbox niet kon lezen. */
export async function submitCollectGoCode(
  code: string,
): Promise<ManualResult | { wrongCode: string } | { expired: true } | { noRoute: true }> {
  const locked = await withConnectionLock(LOCK_TTL_MS, async () => {
    const now = Date.now();
    const state = await getConnectionState();
    if (state.status !== "WAITING_FOR_CODE" || !state.pending || now - state.pending.requestedAt > PENDING_LOGIN_TTL_MS) {
      return { expired: true as const };
    }
    if (!xtraRoute()) return { noRoute: true as const };
    const options = await loginOptions(false);
    const outcome = await submitLoginCode(state.jar, { settings: state.pending.settings }, code, options);
    if (outcome.kind === "wrongCode") {
      state.jar = outcome.jar;
      await saveConnectionState(state);
      return { wrongCode: outcome.message };
    }
    return settle(state, outcome, now);
  });
  return locked.ok ? locked.value : { busy: true };
}

/**
 * De cookies uit de browser van een beheerder worden de sessie van de server
 * (zie `browserSession.ts`), en meteen volgt een ronde. Die tikt nooit het
 * wachtwoord in: vraagt Xtra erom, dan was de geplakte sessie niet (meer)
 * geldig, en dat zegt het scherm.
 */
export async function adoptBrowserSession(jar: CookieJar): Promise<ManualResult> {
  const locked = await withConnectionLock(LOCK_TTL_MS, async () => {
    const state = await getConnectionState();
    await saveConnectionState({ ...state, jar, pending: null, lastError: null });
    return runRound(true, false);
  });
  return locked.ok ? locked.value : { busy: true };
}

/** Vergeet de sessie (bv. na een wachtwoordwijziging); de kastickets blijven. */
export async function forgetCollectGoSession(): Promise<void> {
  const state = await getConnectionState();
  await saveConnectionState({
    ...state,
    status: "NOT_CONNECTED",
    jar: [],
    pending: null,
    lastError: null,
  });
}
