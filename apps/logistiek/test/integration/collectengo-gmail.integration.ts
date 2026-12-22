import { createCipheriv, generateKeyPairSync, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import type { Prisma } from '@prisma/client';

/**
 * De Collect&Go-bevestigingen uit Gmail, tegen een echte database en met een
 * nagebootste Google (`fetch` vervangen): de mail komt via het groepsadres
 * binnen, wordt één keer bewaard, en een tweede ronde haalt ze niet opnieuw
 * binnen. Van een mail die niet van Collect&Go komt, worden enkel de
 * kopregels gevraagd.
 */

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const KEYS = ['google.config', 'collectengo.gmail', 'collectengo.gmail.state'] as const;
const saved = new Map<string, Prisma.InputJsonValue | null>();

// Een eigen reservatienummer, zodat een bestelling met het nummer uit de
// fixture in de lokale database niet vervangen wordt.
const reservationNumber = `9${String(Date.now()).slice(-7)}`;
const messageId = `<test-gmail-${randomUUID()}@collectandgo.be>`;
const fixture = readFileSync(path.join(__dirname, '../fixtures/collectengo-mail.txt'), 'utf8').replace(
  '40288042',
  reservationNumber
);
const since = Date.now() - 24 * 3_600_000;
const orderAt = since + 3_600_000;
const otherAt = since + 2 * 3_600_000;

function rawMail(): string {
  return [
    "From: \"'Collect&Go' via Logistiek\" <logistiek@vtk.be>",
    'Reply-To: Collect&Go <noreply@collectandgo.be>',
    'To: transport@vtk.be',
    'Subject: Bevestiging van je reservatie',
    `Message-ID: ${messageId}`,
    `Date: ${new Date(orderAt).toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    fixture,
  ].join('\r\n');
}

function encrypt(plain: string): string {
  const key = scryptSync(process.env.BETTER_AUTH_SECRET!, 'vtk-settings-enc-v1', 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

type Call = { url: string };
const calls: Call[] = [];

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

function fakeGoogle(input: RequestInfo | URL): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  calls.push({ url });
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    return Promise.resolve(json({ access_token: 'test-token', expires_in: 3600 }));
  }
  const match = url.match(/\/users\/([^/]+)\/messages(?:\/([^?]+))?/);
  if (!match) return Promise.resolve(new Response('{}', { status: 404 }));
  const [, , id] = match;
  if (!id) return Promise.resolve(json({ messages: [{ id: 'other' }, { id: 'order' }] }));
  if (id === 'order' && url.includes('format=raw')) {
    return Promise.resolve(
      json({ id, internalDate: String(orderAt), raw: Buffer.from(rawMail()).toString('base64url') })
    );
  }
  if (id === 'order') {
    return Promise.resolve(
      json({
        id,
        internalDate: String(orderAt),
        payload: {
          headers: [
            { name: 'From', value: "'Collect&Go' via Logistiek <logistiek@vtk.be>" },
            { name: 'Reply-To', value: 'Collect&Go <noreply@collectandgo.be>' },
            { name: 'Subject', value: 'Bevestiging van je reservatie' },
          ],
        },
      })
    );
  }
  if (id === 'other' && !url.includes('format=raw')) {
    return Promise.resolve(
      json({
        id,
        internalDate: String(otherAt),
        payload: { headers: [{ name: 'From', value: 'Sam <logistiek_2627@vtk.be>' }, { name: 'Subject', value: 'Fwd: Collect&Go' }] },
      })
    );
  }
  return Promise.resolve(new Response('{}', { status: 404 }));
}

describe('Collect&Go uit Gmail', () => {
  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ||= 'test-secret-voor-de-integratietest';
    for (const key of KEYS) {
      const row = await prisma.setting.findUnique({ where: { key } });
      saved.set(key, (row?.value as Prisma.InputJsonValue | undefined) ?? null);
    }
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const google = {
      domain: 'vtk.be',
      subject: 'youtrack@vtk.be',
      clientEmail: 'test@vtk-site.iam.gserviceaccount.com',
      privateKeyEnc: encrypt(pem),
    };
    const settings = { enabled: true, mailbox: '', since: new Date(since).toISOString() };
    for (const [key, value] of [
      ['google.config', google],
      ['collectengo.gmail', settings],
    ] as const) {
      await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    await prisma.setting.deleteMany({ where: { key: 'collectengo.gmail.state' } });
    vi.stubGlobal('fetch', vi.fn(fakeGoogle));
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await prisma.collectEnGoOrder.deleteMany({ where: { messageId } });
    for (const key of KEYS) {
      const value = saved.get(key);
      if (value === null || value === undefined) await prisma.setting.deleteMany({ where: { key } });
      else await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
  });

  it('haalt de bevestiging binnen en opent enkel die mail helemaal', async () => {
    const { pollCollectEnGoGmail } = await import('@/lib/collectengo/gmail');
    const result = await pollCollectEnGoGmail();
    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({ disabled: false, fetched: 1, created: 1 });

    const order = await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { messageId } });
    expect(order).toMatchObject({ reservationNumber, source: 'GMAIL', status: 'NEW' });
    expect(order.receivedAt.getTime()).toBe(orderAt);

    expect(calls.some((call) => call.url.includes('/messages/other') && call.url.includes('format=raw'))).toBe(false);
    const list = calls.find((call) => /\/messages\?/.test(call.url));
    expect(decodeURIComponent(list!.url)).toContain(`after:${Math.floor((since - 120_000) / 1000)}`);

    const { getGmailState } = await import('@/lib/collectengo/gmail');
    const state = await getGmailState();
    // De cursor staat na de laatste mail die bekeken werd, ook die van Sam.
    expect(state.cursor).toBe(otherAt);
    expect(state.lastError).toBeNull();
  });

  it('een tweede ronde zoekt vanaf de cursor en haalt dezelfde mail niet opnieuw binnen', async () => {
    calls.length = 0;
    const { pollCollectEnGoGmail } = await import('@/lib/collectengo/gmail');
    const result = await pollCollectEnGoGmail();
    expect(result).toMatchObject({ created: 0, replaced: 0, skipped: 1 });
    expect(await prisma.collectEnGoOrder.count({ where: { messageId } })).toBe(1);

    const list = calls.find((call) => /\/messages\?/.test(call.url));
    expect(decodeURIComponent(list!.url)).toContain(`after:${Math.floor((otherAt - 120_000) / 1000)}`);
  });

  it('doet niets zolang het team Gmail niet aanzette', async () => {
    await prisma.setting.update({
      where: { key: 'collectengo.gmail' },
      data: { value: { enabled: false, mailbox: '', since: new Date(since).toISOString() } },
    });
    calls.length = 0;
    const { pollCollectEnGoGmail } = await import('@/lib/collectengo/gmail');
    expect(await pollCollectEnGoGmail()).toMatchObject({ disabled: true, fetched: 0 });
    expect(calls).toEqual([]);
  });
});
