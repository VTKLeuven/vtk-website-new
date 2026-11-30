import "server-only";

import { getGoogleConfig, type GoogleConfig } from "@/lib/google/config";
import { getGmailMessage, searchGmail } from "@/lib/google/client";
import { getCollectGoConfig } from "./connection";
import { gmailToCodeMail, parseXtraCodeMail } from "./receipts";

/**
 * De verificatiecode van Xtra uit de mailbox halen.
 *
 * Het Xtra-account staat op `transport@vtk.be`, en die mail komt via de groep
 * Logistiek ook in de mailbox van het beheerdersaccount van de
 * Google-koppeling terecht. Twee manieren om ze te lezen, in deze volgorde:
 *
 * 1. **Gmail-API**, als het service-account van `lib/google` (zie
 *    docs/google-workspace.md), met een eigen scope `gmail.readonly` in de
 *    delegatie. De mailbox is `codeMailbox` uit de Xtra-instellingen, en anders
 *    de `subject` van de Google-koppeling.
 * 2. **IMAP**, met de instellingen van de uitleendienst (`COLLECTENGO_IMAP_*`,
 *    zie `apps/logistiek/lib/collectengo`), voor een server zonder Google.
 *
 * Zonder een van beide typt een beheerder de code zelf in. Enkel lezen: we
 * zetten niets op gelezen en verplaatsen niets; het is een mailbox van mensen.
 */

type ImapConfig = { host: string; port: number; user: string; password: string; mailbox: string; secure: boolean };

function imapConfig(): ImapConfig | null {
  const host = process.env.COLLECTENGO_IMAP_HOST?.trim();
  const user = process.env.COLLECTENGO_IMAP_USER?.trim();
  const password = process.env.COLLECTENGO_IMAP_PASSWORD;
  if (!host || !user || !password) return null;
  const port = Number.parseInt(process.env.COLLECTENGO_IMAP_PORT ?? "", 10) || 993;
  return {
    host,
    port,
    user,
    password,
    mailbox: process.env.COLLECTENGO_IMAP_MAILBOX?.trim() || "INBOX",
    secure: process.env.COLLECTENGO_IMAP_SECURE !== "false" && port !== 143,
  };
}

async function gmailSource(): Promise<{ cfg: GoogleConfig; mailbox: string } | null> {
  const cfg = await getGoogleConfig();
  if (!cfg) return null;
  const { codeMailbox } = await getCollectGoConfig();
  return { cfg, mailbox: codeMailbox || cfg.subject };
}

/** Kan de site de code zelf lezen, en waar? Voor het scherm Verbinding. */
export async function codeMailSource(): Promise<{ kind: "gmail"; mailbox: string } | { kind: "imap"; mailbox: string } | null> {
  const gmail = await gmailSource();
  if (gmail) return { kind: "gmail", mailbox: gmail.mailbox };
  const imap = imapConfig();
  return imap ? { kind: "imap", mailbox: `${imap.user} (${imap.mailbox})` } : null;
}

async function readOnceGmail(source: { cfg: GoogleConfig; mailbox: string }, since: number): Promise<string | null> {
  // `after:` telt in seconden; twee minuten speling, de juiste minuut toetsen we hieronder.
  const ids = await searchGmail(source.cfg, source.mailbox, `subject:verificatiecode after:${Math.floor((since - 120_000) / 1000)}`, 10);
  for (const id of ids) {
    const message = await getGmailMessage(source.cfg, source.mailbox, id);
    if (!message) continue;
    const mail = gmailToCodeMail(message);
    if (mail.receivedAt && mail.receivedAt < since - 60_000) continue;
    const code = parseXtraCodeMail(mail);
    if (code) return code;
  }
  return null;
}

type BodyNode = { part?: string; type?: string; childNodes?: BodyNode[] };

/** Het HTML-deel (of anders het tekstdeel) van een mail, met zijn part-nummer. */
function findBodyPart(node: BodyNode | undefined): { part: string; html: boolean } | null {
  if (!node) return null;
  const type = (node.type ?? "").toLowerCase();
  if (type === "text/html") return { part: node.part ?? "1", html: true };
  let text: { part: string; html: boolean } | null = type === "text/plain" ? { part: node.part ?? "1", html: false } : null;
  for (const child of node.childNodes ?? []) {
    const found = findBodyPart(child);
    if (found?.html) return found;
    if (found && !text) text = found;
  }
  return text;
}

async function readOnce(config: ImapConfig, since: number): Promise<string | null> {
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    logger: false,
  });
  try {
    await client.connect();
    const lock = await client.getMailboxLock(config.mailbox);
    try {
      // SINCE is per dag; de juiste minuut filteren we hieronder op de datum.
      const uids = await client.search({ since: new Date(since - 24 * 60 * 60 * 1000), subject: "verificatiecode" }, { uid: true });
      if (!uids || uids.length === 0) return null;
      // Nieuwste eerst: na "opnieuw verzenden" geldt enkel de laatste code.
      for (const uid of [...uids].sort((a, b) => b - a).slice(0, 10)) {
        const message = await client.fetchOne(String(uid), { envelope: true, bodyStructure: true, internalDate: true }, { uid: true });
        if (!message) continue;
        const stamp = message.internalDate ?? message.envelope?.date;
        const received = stamp ? new Date(stamp).getTime() : 0;
        // Een minuut speling voor een klok die niet gelijk loopt.
        if (received < since - 60_000) continue;
        const envelope = message.envelope;
        const senders = [...(envelope?.from ?? []), ...(envelope?.replyTo ?? []), ...(envelope?.sender ?? [])]
          .map((address) => address.address ?? "")
          .filter(Boolean);
        const bodyPart = findBodyPart(message.bodyStructure as BodyNode | undefined);
        if (!bodyPart) continue;
        const download = await client.download(String(uid), bodyPart.part, { uid: true });
        if (!download.content) continue;
        const chunks: Buffer[] = [];
        for await (const chunk of download.content) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks).toString("utf8");
        const code = parseXtraCodeMail({
          subject: envelope?.subject ?? "",
          senders,
          html: bodyPart.html ? body : null,
          text: bodyPart.html ? null : body,
        });
        if (code) return code;
      }
      return null;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
}

export type CodeWait = { code: string | null; problem: string | null };

/**
 * Wacht tot de code er is, hoogstens `timeoutMs`. Xtra mailt binnen enkele
 * seconden, maar de omweg via de groep Logistiek kan iets langer duren.
 * `problem` zegt waarom het niet lukte als een bron faalde (bv. een scope die
 * niet in de delegatie staat), zodat het scherm dat kan tonen.
 */
export async function waitForXtraCode(since: number, timeoutMs = 60_000): Promise<CodeWait> {
  const gmail = await gmailSource();
  const imap = imapConfig();
  if (!gmail && !imap) return { code: null, problem: null };
  const deadline = Date.now() + timeoutMs;
  let problem: string | null = null;
  for (;;) {
    if (gmail) {
      try {
        const code = await readOnceGmail(gmail, since);
        if (code) return { code, problem: null };
      } catch (error) {
        problem = `De mailbox ${gmail.mailbox} lezen via Google lukte niet: ${error instanceof Error ? error.message : String(error)}. Staat gmail.readonly in de delegatie van het service-account?`;
      }
    }
    if (imap) {
      try {
        const code = await readOnce(imap, since);
        if (code) return { code, problem: null };
      } catch (error) {
        problem = `De mailbox lezen via IMAP lukte niet: ${error instanceof Error ? error.message : String(error)}.`;
      }
    }
    if (Date.now() + 5_000 > deadline) {
      if (problem) console.error("[collectgo]", problem);
      return { code: null, problem };
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
}
