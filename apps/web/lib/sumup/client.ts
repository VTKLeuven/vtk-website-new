import "server-only";

/**
 * Een kleine client voor de Cloud API van SumUp: de Solo koppelen, er een
 * betaling naar sturen, die afbreken, en de uitkomst opvragen.
 *
 * Geen SDK: het zijn zes aanroepen, en een extra pakket betekent een lockfile
 * die over platformen heen moet kloppen (zie AGENTS.md). De vormen komen uit de
 * API-referentie op developer.sumup.com (november 2026).
 *
 * De API-sleutel van een merchant geeft volgens SumUp "the full set of
 * permissions" op dat account, ook terugbetalen. Hij verlaat de server dus
 * nooit, en deze module kent enkel de aanroepen die de balie nodig heeft.
 */

/**
 * Enkel om lokaal te testen tegen een nagebootste SumUp (`SUMUP_API_URL`); op
 * de server staat die niet, en dan is het de echte API. Wie deze variabele kan
 * zetten, kan ook de sleutel lezen, dus ze opent niets nieuws.
 */
const API = process.env.SUMUP_API_URL || "https://api.sumup.com";
const TIMEOUT_MS = 10_000;

export type SumUpCredentials = {
  merchantCode: string;
  apiKey: string;
};

export type SumUpReader = {
  id: string;
  name: string;
  /** "unknown" | "processing" | "paired" | "expired" */
  status: string;
  model: string | null;
  identifier: string | null;
};

export type SumUpReaderStatus = {
  /** "ONLINE" | "OFFLINE" */
  status: string;
  /** "IDLE" | "WAITING_FOR_CARD" | "WAITING_FOR_PIN" | ... */
  state: string | null;
  batteryLevel: number | null;
};

export type SumUpTransaction = {
  id: string;
  transactionCode: string | null;
  /** "SUCCESSFUL" | "CANCELLED" | "FAILED" | "PENDING" | "REFUNDED" */
  status: string;
  /** In euro, niet in cent: zo geeft SumUp het terug. */
  amount: number;
  currency: string;
};

/** Een fout van SumUp, met de code die SumUp meegaf (bv. `READER_BUSY`). */
export class SumUpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
    this.name = "SumUpError";
  }
}

/**
 * SumUp heeft drie foutvormen, verschillend per endpoint: `{errors: {type,
 * detail}}`, problem+json (`{type, title, detail}`) en bij de transacties
 * `{error_code, message}`. Dit haalt er telkens een code en een zin uit.
 */
export function parseSumUpError(status: number, body: unknown): SumUpError {
  const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const errors = record.errors && typeof record.errors === "object" ? (record.errors as Record<string, unknown>) : null;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

  let code = text(errors?.type) ?? text(record.error_code);
  // Problem+json: het type is een URL (".../problem/reader-offline").
  const problemType = text(record.type);
  if (!code && problemType) {
    const slug = problemType.split("/").pop() ?? "";
    code = slug ? slug.replace(/-/g, "_").toUpperCase() : null;
  }
  const detail = text(errors?.detail) ?? text(record.detail) ?? text(record.title) ?? text(record.message);
  return new SumUpError(status, code, detail ?? `SumUp antwoordde met ${status}.`);
}

async function call<T>(
  credentials: SumUpCredentials,
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; allow404?: boolean } = {},
): Promise<T | null> {
  const response = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      Accept: "application/json",
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (init.allow404 && response.status === 404) return null;
  const raw = await response.text();
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) throw parseSumUpError(response.status, parsed);
  return parsed as T;
}

const merchant = (credentials: SumUpCredentials) =>
  `/v0.1/merchants/${encodeURIComponent(credentials.merchantCode)}`;

type RawReader = {
  id: string;
  name?: string;
  status?: string;
  device?: { identifier?: string; model?: string };
};

function toReader(raw: RawReader): SumUpReader {
  return {
    id: raw.id,
    name: raw.name ?? raw.id,
    status: raw.status ?? "unknown",
    model: raw.device?.model ?? null,
    identifier: raw.device?.identifier ?? null,
  };
}

export async function listReaders(credentials: SumUpCredentials): Promise<SumUpReader[]> {
  const body = await call<{ items?: RawReader[] }>(credentials, `${merchant(credentials)}/readers`);
  return (body?.items ?? []).map(toReader);
}

/** Koppelt een Solo met de code die hij toont (Connections › API › Connect, uitgelogd). */
export async function createReader(
  credentials: SumUpCredentials,
  pairingCode: string,
  name: string,
): Promise<SumUpReader> {
  const body = await call<RawReader>(credentials, `${merchant(credentials)}/readers`, {
    method: "POST",
    body: { pairing_code: pairingCode, name },
  });
  if (!body?.id) throw new SumUpError(502, null, "SumUp gaf geen Solo terug.");
  return toReader(body);
}

export async function readerStatus(credentials: SumUpCredentials, readerId: string): Promise<SumUpReaderStatus> {
  const body = await call<{ data?: { status?: string; state?: string; battery_level?: number } }>(
    credentials,
    `${merchant(credentials)}/readers/${encodeURIComponent(readerId)}/status`,
  );
  return {
    status: body?.data?.status ?? "OFFLINE",
    state: body?.data?.state ?? null,
    batteryLevel: typeof body?.data?.battery_level === "number" ? body.data.battery_level : null,
  };
}

export type ReaderCheckoutInput = {
  amountCents: number;
  description: string;
  /** Enkel https: SumUp weigert iets anders. */
  returnUrl: string | null;
  affiliate: { appId: string; key: string; foreignTransactionId: string } | null;
};

/**
 * Zet een bedrag op de Solo. Het antwoord zegt enkel dat SumUp de opdracht
 * aanvaardde, niet dat er betaald is: dat komt later, via
 * {@link getTransactionByClientId}.
 */
export async function createReaderCheckout(
  credentials: SumUpCredentials,
  readerId: string,
  input: ReaderCheckoutInput,
): Promise<{ clientTransactionId: string }> {
  const body = await call<{ data?: { client_transaction_id?: string } }>(
    credentials,
    `${merchant(credentials)}/readers/${encodeURIComponent(readerId)}/checkout`,
    {
      method: "POST",
      body: {
        total_amount: { currency: "EUR", minor_unit: 2, value: input.amountCents },
        description: input.description,
        ...(input.returnUrl ? { return_url: input.returnUrl } : {}),
        ...(input.affiliate
          ? {
              affiliate: {
                app_id: input.affiliate.appId,
                key: input.affiliate.key,
                foreign_transaction_id: input.affiliate.foreignTransactionId,
              },
            }
          : {}),
      },
    },
  );
  const clientTransactionId = body?.data?.client_transaction_id;
  if (!clientTransactionId) throw new SumUpError(502, null, "SumUp gaf geen transactie-id terug.");
  return { clientTransactionId };
}

/** Breekt de betaling af die op de Solo wacht op een kaart. Asynchroon: de uitkomst volgt als FAILED. */
export async function terminateReaderCheckout(credentials: SumUpCredentials, readerId: string): Promise<void> {
  await call(credentials, `${merchant(credentials)}/readers/${encodeURIComponent(readerId)}/terminate`, {
    method: "POST",
  });
}

/** De transactie bij een `client_transaction_id`, of `null` zolang SumUp ze nog niet kent. */
export async function getTransactionByClientId(
  credentials: SumUpCredentials,
  clientTransactionId: string,
): Promise<SumUpTransaction | null> {
  const query = new URLSearchParams({ client_transaction_id: clientTransactionId });
  const body = await call<{
    id?: string;
    transaction_code?: string;
    status?: string;
    amount?: number;
    currency?: string;
  }>(
    credentials,
    `/v2.1/merchants/${encodeURIComponent(credentials.merchantCode)}/transactions?${query.toString()}`,
    { allow404: true },
  );
  if (!body?.id || !body.status) return null;
  return {
    id: body.id,
    transactionCode: body.transaction_code ?? null,
    status: body.status,
    amount: typeof body.amount === "number" ? body.amount : Number.NaN,
    currency: body.currency ?? "",
  };
}
