import "server-only";

import http from "node:http";
import net from "node:net";
import tls from "node:tls";
import zlib from "node:zlib";

/**
 * Hoe de site met Xtra praat: altijd langs de relay, nooit rechtstreeks vanaf
 * de server.
 *
 * Xtra beslist op eigen inschatting of een aanmelding een sms-code vraagt, en
 * een aanvraag vanaf een IP van een datacenter lijkt verdacht. De prijsscan van
 * Collect&Go loopt om dezelfde reden al langs de relay van de deurscanner
 * (`PRICE_BROWSER_PROXY`, uit `infra/price-browser/.env`, dat de website ook
 * inleest). Hier dezelfde relay, of een eigen via `COLLECTGO_PROXY`.
 *
 * Zonder relay praat de site **niet** met Xtra. `COLLECTGO_PROXY=direct` zet
 * dat bewust uit, voor lokaal testen vanop een gewone verbinding.
 *
 * Eigen code met `node:http`/`node:tls` in plaats van `fetch`: de `fetch` van
 * Node kent per aanvraag geen proxy zonder het pakket `undici`, en
 * `NODE_USE_ENV_PROXY` zou elk verzoek van de site langs de relay sturen.
 * De relay mag een HTTP-proxy zijn (CONNECT) of SOCKS5, met of zonder
 * gebruikersnaam en wachtwoord in de URL.
 */

export type XtraRoute = { kind: "direct" } | { kind: "proxy"; url: URL };

/** De relay voor Xtra, of null als er geen is (dan doet de site niets). */
export function xtraRoute(): XtraRoute | null {
  const raw = (process.env.COLLECTGO_PROXY ?? "").trim() || (process.env.PRICE_BROWSER_PROXY ?? "").trim();
  if (!raw) return null;
  if (raw === "direct") return { kind: "direct" };
  try {
    const url = new URL(raw);
    if (!["http:", "socks5:", "socks5h:"].includes(url.protocol) || !url.hostname) return null;
    return { kind: "proxy", url };
  } catch {
    return null;
  }
}

/** Voor het scherm Verbinding: langs waar, zonder wachtwoord. */
export function describeRoute(route: XtraRoute | null): string | null {
  if (!route) return null;
  if (route.kind === "direct") return "rechtstreeks (COLLECTGO_PROXY=direct)";
  return `${route.url.protocol}//${route.url.hostname}${route.url.port ? `:${route.url.port}` : ""}`;
}

export class NoRouteError extends Error {
  constructor() {
    super("Er is geen relay ingesteld (PRICE_BROWSER_PROXY of COLLECTGO_PROXY); de site praat niet rechtstreeks met Xtra.");
  }
}

function once(socket: net.Socket, event: "connect" | "secureConnect"): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    socket.once("error", onError);
    socket.once(event, () => {
      socket.off("error", onError);
      resolve();
    });
  });
}

/** Leest precies `n` bytes (of tot `until` past) van een socket die nog niet aan TLS hangt. */
function readUntil(socket: net.Socket, done: (buffer: Buffer) => number | null): Promise<{ head: Buffer; rest: Buffer }> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const cleanup = () => {
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
    };
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const end = done(buffer);
      if (end !== null) {
        cleanup();
        resolve({ head: buffer.subarray(0, end), rest: buffer.subarray(end) });
      } else if (buffer.length > 16_384) {
        cleanup();
        reject(new Error("De relay gaf een onverwacht antwoord."));
      }
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error("De relay sloot de verbinding."));
    };
    socket.on("data", onData);
    socket.once("error", onError);
    socket.once("close", onClose);
  });
}

async function tunnelHttp(proxy: URL, host: string, port: number): Promise<net.Socket> {
  const socket = net.connect(Number(proxy.port || 80), proxy.hostname);
  await once(socket, "connect");
  const auth = proxy.username
    ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}\r\n`
    : "";
  socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`);
  const { head } = await readUntil(socket, (buffer) => {
    const end = buffer.indexOf("\r\n\r\n");
    return end === -1 ? null : end + 4;
  });
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(head.toString("latin1"))?.[1];
  if (status !== "200") {
    socket.destroy();
    throw new Error(`De relay weigerde de verbinding naar ${host} (HTTP ${status ?? "?"}).`);
  }
  return socket;
}

async function tunnelSocks5(proxy: URL, host: string, port: number): Promise<net.Socket> {
  const socket = net.connect(Number(proxy.port || 1080), proxy.hostname);
  await once(socket, "connect");
  const withAuth = Boolean(proxy.username);
  socket.write(Buffer.from(withAuth ? [5, 1, 2] : [5, 1, 0]));
  const greeting = await readUntil(socket, (buffer) => (buffer.length >= 2 ? 2 : null));
  if (greeting.head[0] !== 5 || greeting.head[1] === 0xff) {
    socket.destroy();
    throw new Error("De SOCKS-relay aanvaardde geen aanmelding.");
  }
  if (greeting.head[1] === 2) {
    const user = Buffer.from(decodeURIComponent(proxy.username));
    const pass = Buffer.from(decodeURIComponent(proxy.password));
    socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]));
    const answer = await readUntil(socket, (buffer) => (buffer.length >= 2 ? 2 : null));
    if (answer.head[1] !== 0) {
      socket.destroy();
      throw new Error("De SOCKS-relay weigerde de gebruikersnaam of het wachtwoord.");
    }
  }
  const name = Buffer.from(host);
  socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 0xff])]));
  const reply = await readUntil(socket, (buffer) => {
    if (buffer.length < 5) return null;
    const length = buffer[3] === 1 ? 4 : buffer[3] === 4 ? 16 : buffer[3] === 3 ? 1 + buffer[4] : -1;
    if (length < 0) return 5;
    return buffer.length >= 4 + length + 2 ? 4 + length + 2 : null;
  });
  if (reply.head[1] !== 0) {
    socket.destroy();
    throw new Error(`De SOCKS-relay kon ${host} niet bereiken (code ${reply.head[1]}).`);
  }
  return socket;
}

async function openTls(route: XtraRoute, host: string): Promise<tls.TLSSocket> {
  const raw =
    route.kind === "direct"
      ? undefined
      : route.url.protocol === "http:"
        ? await tunnelHttp(route.url, host, 443)
        : await tunnelSocks5(route.url, host, 443);
  const secure = raw ? tls.connect({ socket: raw, servername: host }) : tls.connect({ host, port: 443, servername: host });
  await once(secure, "secureConnect");
  return secure;
}

export type XtraResponse = {
  status: number;
  location: string | null;
  setCookies: string[];
  contentType: string;
  body: Buffer;
};

const MAX_BODY = 20_000_000;

/** Eén HTTPS-aanvraag langs de relay, zonder redirects te volgen. */
export async function xtraRequest(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
): Promise<XtraResponse> {
  const route = xtraRoute();
  if (!route) throw new NoRouteError();
  const target = new URL(url);
  if (target.protocol !== "https:") throw new Error("Enkel https naar Xtra.");
  const socket = await Promise.race([
    openTls(route, target.hostname),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("De relay naar Xtra antwoordde niet op tijd. Staat de deurscanner aan en op het tailnet?")), timeoutMs),
    ),
  ]);

  return new Promise<XtraResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      request.destroy(new Error(`Xtra antwoordde niet binnen ${Math.round(timeoutMs / 1000)} seconden.`));
    }, timeoutMs);
    const request = http.request(
      {
        method: init.method,
        host: target.hostname,
        path: `${target.pathname}${target.search}`,
        headers: {
          host: target.host,
          "accept-encoding": "gzip, deflate, br",
          connection: "close",
          ...init.headers,
          ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}),
        },
        createConnection: () => socket,
      },
      (res) => {
        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        const stream =
          encoding === "gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "br"
              ? res.pipe(zlib.createBrotliDecompress())
              : encoding === "deflate"
                ? res.pipe(zlib.createInflate())
                : res;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY) {
            request.destroy(new Error("Het antwoord van Xtra was te groot."));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => {
          clearTimeout(timer);
          const cookies = res.headers["set-cookie"];
          resolve({
            status: res.statusCode ?? 0,
            location: typeof res.headers.location === "string" ? res.headers.location : null,
            setCookies: Array.isArray(cookies) ? cookies : cookies ? [cookies] : [],
            contentType: String(res.headers["content-type"] ?? ""),
            body: Buffer.concat(chunks),
          });
        });
        stream.on("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
      },
    );
    request.on("error", (error) => {
      clearTimeout(timer);
      socket.destroy();
      reject(error);
    });
    if (init.body !== undefined) request.write(init.body);
    request.end();
  });
}
