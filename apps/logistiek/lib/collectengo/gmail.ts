import 'server-only';

import { createSign } from 'node:crypto';
import { prisma } from '@vtk/db';
import { decryptSecret } from '../secrets';
import { parseCollectEnGoMail } from './parse';
import { storeParsedOrder } from './store';
import {
  EMPTY_GMAIL_STATE,
  GMAIL_SETTING_KEY,
  GMAIL_STATE_KEY,
  buildGmailQuery,
  gmailInternalDate,
  gmailSearchStart,
  isCollectEnGoSender,
  readGmailSettings,
  readGmailState,
  type CollectEnGoGmailSettings,
  type CollectEnGoGmailState,
} from './gmail-core';
import type { PollResult } from './imap';

/**
 * De Collect&Go-bevestigingen uit Gmail lezen, met de Google-koppeling van
 * vtk.be (`google.config`, ingesteld op /admin/google): het service-account
 * met domeinbrede delegatie en de scope `gmail.readonly`. Dezelfde scope en
 * dezelfde mailbox als de verificatiecode van Xtra (`apps/web/lib/collectgo`).
 *
 * Enkel lezen. We markeren niets als gelezen en verplaatsen niets: het is een
 * mailbox van mensen. Daarom geen "ongelezen" als wachtrij zoals bij IMAP, maar
 * een cursor (`internalDate` van de laatst verwerkte mail) plus de Message-ID,
 * die een mail die twee keer langskomt tegenhoudt.
 *
 * Van een mail die niet van Collect&Go komt, lezen we enkel de kopregels.
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/** Meer gevonden mails dan dit in één venster: kies een latere startdatum. */
const MAX_LISTED = 500;
/** Zoveel bestellingen per ronde; de rest neemt de volgende ronde mee. */
const MAX_ORDERS_PER_RUN = 25;

type ServiceAccount = { subject: string; clientEmail: string; privateKey: string };

/** De Google-koppeling van vtk.be, of `null` wanneer die niet ingesteld is. */
async function serviceAccount(): Promise<ServiceAccount | null> {
  const row = await prisma.setting.findUnique({ where: { key: 'google.config' } });
  const stored = (row?.value ?? null) as { subject?: string; clientEmail?: string; privateKeyEnc?: string } | null;
  if (!stored?.subject || !stored.clientEmail || !stored.privateKeyEnc) return null;
  let privateKey: string;
  try {
    // Zelfde normalisatie als apps/web/lib/google/config.ts: een sleutel uit een
    // gekopieerde JSON draagt letterlijke `\n`-reeksen.
    privateKey = decryptSecret(stored.privateKeyEnc).replace(/\\n/g, '\n').trim();
  } catch {
    return null;
  }
  if (!privateKey.includes('BEGIN')) return null;
  return { subject: stored.subject.toLowerCase(), clientEmail: stored.clientEmail, privateKey };
}

export class GmailError extends Error {}

const tokens = new Map<string, { token: string; expiresAt: number }>();

function base64url(value: string): string {
  return Buffer.from(value).toString('base64url');
}

async function accessToken(account: ServiceAccount, mailbox: string): Promise<string> {
  const cached = tokens.get(mailbox);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  const head = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(
    JSON.stringify({ iss: account.clientEmail, sub: mailbox, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })
  );
  const signature = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(account.privateKey, 'base64url');
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${head}.${claim}.${signature}`,
    }),
  });
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!json.access_token) {
    if (json.error === 'unauthorized_client') {
      throw new GmailError(
        'De Google-koppeling mag geen mail lezen: zet de scope gmail.readonly in de domeinbrede delegatie (docs/google-workspace.md).'
      );
    }
    if (json.error === 'invalid_grant') {
      throw new GmailError(`${mailbox} is geen account met Gmail in vtk.be. Kies een mailbox waar de bevestigingen toekomen.`);
    }
    throw new GmailError(`Google gaf geen toegang (${json.error ?? response.status}).`);
  }
  tokens.set(mailbox, { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 });
  return json.access_token;
}

async function gmailGet<T>(token: string, mailbox: string, path: string): Promise<T> {
  const response = await fetch(`${GMAIL}/${encodeURIComponent(mailbox)}/${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new GmailError(`Gmail antwoordde ${response.status}${body.error?.message ? `: ${body.error.message}` : ''}.`);
  }
  return (await response.json()) as T;
}

type ListResponse = { messages?: Array<{ id: string }>; nextPageToken?: string };
type MetadataResponse = {
  id: string;
  internalDate?: string;
  payload?: { headers?: Array<{ name: string; value: string }> };
};
type RawResponse = { id: string; internalDate?: string; raw?: string };

const METADATA_HEADERS = ['From', 'Reply-To', 'X-Original-From', 'X-Original-Sender', 'Sender', 'Subject', 'Date'];

async function listIds(token: string, mailbox: string, query: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, maxResults: '100' });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await gmailGet<ListResponse>(token, mailbox, `messages?${params}`);
    for (const message of page.messages ?? []) ids.push(message.id);
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length <= MAX_LISTED);
  return ids;
}

async function metadata(token: string, mailbox: string, id: string) {
  const params = new URLSearchParams({ format: 'metadata' });
  for (const header of METADATA_HEADERS) params.append('metadataHeaders', header);
  const message = await gmailGet<MetadataResponse>(token, mailbox, `messages/${id}?${params}`);
  const headers = Object.fromEntries((message.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
  return { id, internalDate: gmailInternalDate(message.internalDate) ?? 0, headers };
}

/** Een handvol tegelijk: genoeg om een ronde kort te houden, weinig genoeg voor de quota. */
async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(...(await Promise.all(items.slice(index, index + size).map(run))));
  }
  return out;
}

export async function getGmailSettings(): Promise<CollectEnGoGmailSettings> {
  const row = await prisma.setting.findUnique({ where: { key: GMAIL_SETTING_KEY } });
  return readGmailSettings(row?.value);
}

export async function getGmailState(): Promise<CollectEnGoGmailState> {
  const row = await prisma.setting.findUnique({ where: { key: GMAIL_STATE_KEY } });
  return readGmailState(row?.value);
}

export async function saveGmailState(state: CollectEnGoGmailState): Promise<void> {
  const value = {
    cursor: state.cursor,
    lastRunAt: state.lastRunAt?.toISOString() ?? null,
    lastError: state.lastError,
    unreadable: state.unreadable.slice(0, 5),
  };
  await prisma.setting.upsert({
    where: { key: GMAIL_STATE_KEY },
    create: { key: GMAIL_STATE_KEY, value },
    update: { value },
  });
}

export type GmailStatus = {
  /** Is er een Google-koppeling op vtk.be (/admin/google)? */
  googleConfigured: boolean;
  /** Het beheerdersaccount van die koppeling: de mailbox als er niets gekozen is. */
  defaultMailbox: string | null;
  settings: CollectEnGoGmailSettings;
  state: CollectEnGoGmailState;
};

export async function gmailStatus(): Promise<GmailStatus> {
  const [account, settings, state] = await Promise.all([serviceAccount(), getGmailSettings(), getGmailState()]);
  return { googleConfigured: account !== null, defaultMailbox: account?.subject ?? null, settings, state };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';
}

function brusselsLabel(ms: number): string {
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

/**
 * Eén ronde: de nieuwe mails van Collect&Go uit Gmail halen, parsen en
 * bewaren. Gooit niet door; wat misging, staat in `errors` en in de status op
 * /beheer/collectengo. `disabled` wanneer het team de bron niet aanzette.
 */
export async function pollCollectEnGoGmail(now = Date.now()): Promise<PollResult & { disabled: boolean }> {
  const result: PollResult & { disabled: boolean } = {
    fetched: 0,
    created: 0,
    replaced: 0,
    skipped: 0,
    errors: [],
    disabled: false,
  };
  const settings = await getGmailSettings();
  if (!settings.enabled) return { ...result, disabled: true };

  const previous = await getGmailState();
  const state: CollectEnGoGmailState = { ...EMPTY_GMAIL_STATE, ...previous, lastRunAt: new Date(now), lastError: null };
  const fail = async (message: string) => {
    result.errors.push(message);
    await saveGmailState({ ...state, lastError: message });
    return result;
  };

  const account = await serviceAccount();
  if (!account) return fail('Er is geen Google-koppeling ingesteld op vtk.be (/admin/google).');
  const mailbox = settings.mailbox || account.subject;

  try {
    const token = await accessToken(account, mailbox);
    const start = gmailSearchStart(settings, previous, now);
    const ids = await listIds(token, mailbox, buildGmailQuery(start));
    if (ids.length > MAX_LISTED) {
      return fail(`Meer dan ${MAX_LISTED} mails sinds ${brusselsLabel(start)}. Kies een latere startdatum.`);
    }

    // Gmail geeft de nieuwste eerst, en niet altijd strikt op datum: eerst de
    // kopregels van alles, dan op datum van oud naar nieuw, zodat de cursor
    // nooit voorbij een mail schuift die nog niet aan de beurt kwam.
    const heads = (await inBatches(ids, 5, (id) => metadata(token, mailbox, id)))
      .filter((head) => head.internalDate >= (settings.since?.getTime() ?? 0))
      .sort((a, b) => a.internalDate - b.internalDate);

    const fromFilter = process.env.COLLECTENGO_IMAP_FROM ?? 'collectandgo';
    const { simpleParser } = await import('mailparser');
    let orders = 0;

    for (const head of heads) {
      if (!isCollectEnGoSender(head.headers, fromFilter)) {
        state.cursor = Math.max(state.cursor ?? 0, head.internalDate);
        continue;
      }
      if (orders >= MAX_ORDERS_PER_RUN) break;
      orders += 1;
      result.fetched += 1;

      // Een fout bij het ophalen laat de cursor staan: de volgende ronde probeert
      // dezelfde mail opnieuw. Een mail die geen bevestiging is, schuift hem wel
      // voorbij en komt in de lijst op het scherm.
      const message = await gmailGet<RawResponse>(token, mailbox, `messages/${head.id}?format=raw`);
      const mail = await simpleParser(Buffer.from(message.raw ?? '', 'base64url'));
      const parsed = parseCollectEnGoMail({ text: mail.text, html: typeof mail.html === 'string' ? mail.html : null });
      if (!parsed.ok) {
        const label = `${brusselsLabel(head.internalDate)}: ${mail.subject ?? head.headers.subject ?? '(geen onderwerp)'}`;
        state.unreadable = [label, ...state.unreadable.filter((item) => item !== label)].slice(0, 5);
      } else {
        try {
          const stored = await storeParsedOrder(parsed.order, {
            source: 'GMAIL',
            // Zonder Message-ID (zelden) houdt de id van Gmail een tweede import tegen.
            messageId: mail.messageId ?? `gmail:${head.id}`,
            receivedAt: new Date(head.internalDate),
          });
          if (stored.status === 'CREATED') result.created += 1;
          else if (stored.status === 'REPLACED') result.replaced += 1;
          else result.skipped += 1;
        } catch (error) {
          // Twee rondes tegelijk (de worker en de knop): de tweede botst op de
          // unieke Message-ID. Dat is dezelfde mail, dus al binnen.
          if (!isUniqueViolation(error)) throw error;
          result.skipped += 1;
        }
      }
      state.cursor = Math.max(state.cursor ?? 0, head.internalDate);
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  await saveGmailState(state);
  return result;
}
