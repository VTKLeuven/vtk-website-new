import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { b2cConfirmedUrl, b2cUrl, classifyB2cPage, readB2cResponse } from "@/lib/collectgo/b2c";
import { cookieHeader, hasCookie, pruneJar, storeCookies } from "@/lib/collectgo/jar";
import {
  gmailToCodeMail,
  normalizeOrderNumber,
  parseEuroCents,
  parseReceiptList,
  parseReceiptPdf,
  parseXtraCodeMail,
  type PdfTextItem,
} from "@/lib/collectgo/receipts";
import { describeRoute, NoRouteError, xtraRequest, xtraRoute } from "@/lib/collectgo/transport";
import { isAllowedXtraPost } from "@/lib/collectgo/xtra";
import { browserSessionFromText, parseCurlRequests } from "@/lib/collectgo/browserSession";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/collectgo/${name}`, import.meta.url), "utf8");

describe("Xtra-kasticketlijst", () => {
  it("leest id, bestandsnaam, winkel, datum en bedrag uit de echte lijst", () => {
    const items = parseReceiptList(fixture("receipts-list.html"));
    expect(items).toEqual([
      { xtraId: "454568210", fileName: "Receipt_30112026_00h00_454568210", storeName: "HEVERLEE (COLRUYT)", date: "2026-11-30", totalCents: 12665 },
      { xtraId: "454566672", fileName: "Receipt_30112026_00h00_454566672", storeName: "HEVERLEE (COLRUYT)", date: "2026-11-30", totalCents: 11722 },
      // De bestandsnaam zegt 7 oktober, de lijst 10 juli (en staat onder "Juli
      // 2026"): de datum komt uit de lijst.
      { xtraId: "411144300", fileName: "Receipt_07102026_00h00_411144300", storeName: "HERENTALS (COLRUYT)", date: "2026-07-10", totalCents: 83282 },
    ]);
  });

  it("laat een onvolledige rij weg in plaats van iets te verzinnen", () => {
    const html = '<a href="/receipts/file/1?filename=x"><strong>X</strong><span class="receipt-date">nooit</span><div class="receipt-amount">€ 1,00</div></a>';
    expect(parseReceiptList(html)).toEqual([]);
  });

  it("leest bedragen met duizendtallen en een harde spatie", () => {
    expect(parseEuroCents("€ 126,65")).toBe(12665);
    expect(parseEuroCents("€ 1.234,56")).toBe(123456);
    expect(parseEuroCents("€ 126.65")).toBe(12665);
    expect(parseEuroCents("€ 12")).toBe(1200);
    expect(parseEuroCents("geen")).toBeNull();
  });
});

describe("kasticket-PDF", () => {
  const pages = JSON.parse(fixture("receipt-pdf-items.json")) as PdfTextItem[][];

  it("haalt ordernummer, kasticketnummer, datum en totaal op positie", () => {
    const fields = parseReceiptPdf(pages);
    expect(fields.orderNumber).toBe("42233036");
    // "80035" staat in de tekststroom pas na de datum en een ander nummer.
    expect(fields.ticketNumber).toBe("80035");
    // 10:47 op de Brusselse klok is in de winter 09:47 UTC.
    expect(fields.purchasedAt?.toISOString()).toBe("2026-11-30T09:47:00.000Z");
    expect(fields.totalCents).toBe(12665);
    expect(fields.missing).toEqual([]);
  });

  it("leest het totaal van de bladzijde waar het staat, niet van dezelfde hoogte op een andere", () => {
    // Zoals kasticket 437191565: "Te betalen:" op bladzijde 2, en op bladzijde
    // 1 op dezelfde hoogte een productregel.
    const header = pages[0].filter((item) => item.y > 700);
    const fields = parseReceiptPdf([
      [...header, { str: "BONI houtskool bbq 6kg", x: 67, y: 479 }, { str: "5.00", x: 420, y: 479.2 }],
      [{ str: "Te betalen:", x: 375, y: 479 }, { str: "€ 957.75", x: 534, y: 479 }],
    ]);
    expect(fields.totalCents).toBe(95775);
  });

  it("zegt wat ontbreekt bij een kasticket zonder ordernummer", () => {
    const withoutOrder = pages.map((page) => page.filter((item) => !/Ordernummer|42233036/.test(item.str)));
    const fields = parseReceiptPdf(withoutOrder);
    expect(fields.orderNumber).toBeNull();
    expect(fields.missing).toEqual(["ordernummer"]);
  });
});

describe("ordernummer", () => {
  it("aanvaardt spaties en een hekje, en weigert wat geen nummer is", () => {
    expect(normalizeOrderNumber("42 292 007")).toBe("42292007");
    expect(normalizeOrderNumber("#42292007")).toBe("42292007");
    expect(normalizeOrderNumber("4229")).toBeNull();
    expect(normalizeOrderNumber("42292007a")).toBeNull();
  });
});

describe("verificatiemail van Xtra", () => {
  const html = fixture("xtra-code-mail.html");
  const senders = ['"\'XTRA\' via Logistiek" <logistiek@vtk.be>', "noreply@mailxtra.colruytgroup.com"];

  it("leest de code uit de echte mail, die via de groep Logistiek binnenkomt", () => {
    expect(parseXtraCodeMail({ subject: "XTRA: Je verificatiecode", senders, html })).toBe("674967");
  });

  it("negeert een mail van iemand anders met hetzelfde onderwerp", () => {
    expect(parseXtraCodeMail({ subject: "XTRA: Je verificatiecode", senders: ["logistiek@vtk.be"], html })).toBeNull();
  });

  it("leest de code ook uit een bericht van de Gmail-API, met de afzender uit X-Original-From", () => {
    const mail = gmailToCodeMail({
      internalDate: "1796037077000",
      payload: {
        mimeType: "text/html",
        headers: [
          { name: "Subject", value: "XTRA: Je verificatiecode" },
          { name: "From", value: "\"'XTRA' via Logistiek\" <logistiek@vtk.be>" },
          { name: "X-Original-From", value: "\"XTRA\" <noreply@mailxtra.colruytgroup.com>" },
        ],
        body: { data: Buffer.from(html, "utf8").toString("base64url") },
      },
    });
    expect(mail.receivedAt).toBe(1796037077000);
    expect(parseXtraCodeMail(mail)).toBe("674967");
  });

  it("negeert een andere mail van Xtra", () => {
    expect(parseXtraCodeMail({ subject: "Je kasticket", senders, html })).toBeNull();
  });
});

describe("cookie-jar", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");

  it("houdt hostcookies bij hun host en domeincookies bij elk subdomein", () => {
    let jar = storeCookies([], "https://profiel.mijnxtra.be/callback", ["__session=abc; Path=/; HttpOnly; Max-Age=86400"], now);
    jar = storeCookies(jar, "https://login.myxtra.be/x", ["x-ms-cpim-sso:t_0=sso; domain=.login.myxtra.be; path=/; secure"], now);
    expect(cookieHeader(jar, "https://profiel.mijnxtra.be/receipts", now)).toBe("__session=abc");
    expect(cookieHeader(jar, "https://login.myxtra.be/a", now)).toBe("x-ms-cpim-sso:t_0=sso");
    expect(cookieHeader(jar, "https://www.collectandgo.be/", now)).toBe("");
    expect(hasCookie(jar, "profiel.mijnxtra.be", "__session", now)).toBe(true);
  });

  it("verwijdert een cookie die vervalt, en vergeet vervallen cookies", () => {
    let jar = storeCookies([], "https://profiel.mijnxtra.be/", ["a=1; Max-Age=60", "b=2"], now);
    jar = storeCookies(jar, "https://profiel.mijnxtra.be/", ["b=; Expires=Thu, 01 Jan 1970 00:00:00 GMT"], now);
    expect(cookieHeader(jar, "https://profiel.mijnxtra.be/", now)).toBe("a=1");
    expect(pruneJar(jar, now + 120_000)).toEqual([]);
  });

  it("weigert een cookie voor een domein dat niet van de server is", () => {
    const jar = storeCookies([], "https://login.myxtra.be/", ["evil=1; Domain=.vtk.be"], now);
    expect(jar[0].domain).toBe("login.myxtra.be");
  });
});

describe("B2C-pagina's", () => {
  const page = (settings: Record<string, unknown>, extra = "") =>
    `<html><head><script>var SETTINGS = ${JSON.stringify(settings)};\n\n</script>${extra}</head></html>`;
  const base = {
    csrf: "tok+en=",
    transId: "StateProperties=eyJ9",
    hosts: { tenant: "/dcsxtraprod.onmicrosoft.com/B2C_1A_signin", policy: "B2C_1A_signin" },
  };

  it("herkent het aanmeldscherm en bouwt de adressen zoals de JavaScript van Microsoft", () => {
    const step = classifyB2cPage(page({ ...base, api: "CombinedSigninAndSignup" }));
    expect(step?.kind).toBe("password");
    if (!step) throw new Error("geen stap");
    expect(b2cUrl(step.settings, "SelfAsserted")).toBe(
      "https://login.myxtra.be/dcsxtraprod.onmicrosoft.com/B2C_1A_signin/SelfAsserted?tx=StateProperties=eyJ9&p=B2C_1A_signin",
    );
    expect(b2cConfirmedUrl(step.settings)).toBe(
      "https://login.myxtra.be/dcsxtraprod.onmicrosoft.com/B2C_1A_signin/api/CombinedSigninAndSignup/confirmed?csrf_token=tok%2Ben%3D&tx=StateProperties=eyJ9&p=B2C_1A_signin",
    );
  });

  it("herkent de sms-stap met het gemaskeerde nummer", () => {
    const phones = '<script>var UV_PHONE = {"PhoneNumbers":[{"Id":1,"MaskedNumber":"XXX-XXX-179"}]};   var CONTENT = {};</script>';
    const step = classifyB2cPage(page({ ...base, api: "Phonefactor" }, phones));
    expect(step).toMatchObject({ kind: "sms", maskedNumber: "XXX-XXX-179", phoneId: "1" });
  });

  it("onderscheidt de keuze van een methode van de e-mailcode bij de kastickets", () => {
    const stepup = { ...base, hosts: { tenant: "/t/B2C_1A_stepup_hinted", policy: "B2C_1A_stepup_hinted" }, api: "SelfAsserted" };
    expect(classifyB2cPage(page({ ...stepup, remoteResource: "https://x/stepUpPreferredMethod.html?a=" }))?.kind).toBe("stepupChoice");
    expect(classifyB2cPage(page(stepup, '<div id="EmailVerificationForStepUpControl"></div>'))?.kind).toBe("stepupEmail");
  });

  it("ziet een telefoonstap zonder e-mail als de sms-stap, zodat de aanmelding stopt", () => {
    const stepup = { ...base, hosts: { tenant: "/t/B2C_1A_stepup_hinted", policy: "B2C_1A_stepup_hinted" }, api: "SelfAsserted" };
    expect(classifyB2cPage(page(stepup, '<div id="PhoneVerificationForStepUpControl"></div>'))?.kind).toBe("sms");
    expect(classifyB2cPage(page(stepup, '<input id="strongAuthenticationPhoneNumber">'))?.kind).toBe("sms");
  });

  it("geeft null voor een pagina die geen B2C is", () => {
    expect(classifyB2cPage("<html>Kastickets</html>")).toBeNull();
  });

  it("leest het antwoord van een stap", () => {
    expect(readB2cResponse('{"status":"200"}')).toEqual({ ok: true, status: "200", message: null });
    expect(readB2cResponse('{"status":"400","message":"Fout wachtwoord"}')).toEqual({ ok: false, status: "400", message: "Fout wachtwoord" });
    expect(readB2cResponse("<html>")).toEqual({ ok: false, status: "", message: null });
  });
});

describe("langs de relay naar Xtra", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("praat zonder relay niet met Xtra", async () => {
    vi.stubEnv("COLLECTGO_PROXY", "");
    vi.stubEnv("PRICE_BROWSER_PROXY", "");
    expect(xtraRoute()).toBeNull();
    await expect(xtraRequest("https://login.myxtra.be/", { method: "GET", headers: {} }, 1000)).rejects.toBeInstanceOf(NoRouteError);
  });

  it("neemt de relay van de prijsscan, tenzij COLLECTGO_PROXY een eigen zet", () => {
    vi.stubEnv("COLLECTGO_PROXY", "");
    vi.stubEnv("PRICE_BROWSER_PROXY", "http://door-pi:3128");
    expect(describeRoute(xtraRoute())).toBe("http://door-pi:3128");
    vi.stubEnv("COLLECTGO_PROXY", "socks5://gebruiker:geheim@100.64.0.9:1080");
    // Het wachtwoord van de relay komt nooit op het scherm.
    expect(describeRoute(xtraRoute())).toBe("socks5://100.64.0.9:1080");
    vi.stubEnv("COLLECTGO_PROXY", "direct");
    expect(xtraRoute()).toEqual({ kind: "direct" });
  });

  it("weigert een relay die het niet kent, in plaats van rechtstreeks te gaan", () => {
    vi.stubEnv("COLLECTGO_PROXY", "ftp://relay:21");
    expect(xtraRoute()).toBeNull();
    vi.stubEnv("COLLECTGO_PROXY", "geen url");
    expect(xtraRoute()).toBeNull();
  });
});

describe("geen sms", () => {
  const tenant = "https://login.myxtra.be/dcsxtraprod.onmicrosoft.com/B2C_1A_stepup_hinted";

  it("laat enkel de aanmelding per wachtwoord en per mail naar Xtra POSTen", () => {
    expect(isAllowedXtraPost(`${tenant}/SelfAsserted?tx=a&p=b`)).toBe(true);
    expect(isAllowedXtraPost(`${tenant}/SelfAsserted/DisplayControlAction/vbeta/EmailVerificationForStepUpControl/SendCode?tx=a`)).toBe(true);
    expect(isAllowedXtraPost(`${tenant}/SelfAsserted/DisplayControlAction/vbeta/EmailVerificationForStepUpControl/VerifyCode?tx=a`)).toBe(true);
  });

  it("weigert elke POST die een sms kan versturen", () => {
    expect(isAllowedXtraPost(`${tenant}/Phonefactor/verify?tx=a&p=b`)).toBe(false);
    expect(isAllowedXtraPost(`${tenant}/SelfAsserted/DisplayControlAction/vbeta/PhoneVerificationForStepUpControl/SendCode?tx=a`)).toBe(false);
    expect(isAllowedXtraPost(`${tenant}/SelfAsserted/DisplayControlAction/vbeta/SmsControl/SendCode`)).toBe(false);
    expect(isAllowedXtraPost(`${tenant}/api/SelfAsserted/confirmed`)).toBe(false);
    expect(isAllowedXtraPost("https://profiel.mijnxtra.be/SelfAsserted")).toBe(false);
  });

  // De sms vertrekt pas op `Phonefactor/verify` met `VERIFICATION_REQUEST`. Die
  // aanvraag hoort nergens in de code te staan; zie xtra.ts.
  it("de code naar Xtra doet nooit de aanvraag die een sms verstuurt", () => {
    for (const file of ["xtra.ts", "sync.ts", "transport.ts"]) {
      const source = readFileSync(new URL(`../lib/collectgo/${file}`, import.meta.url), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(source, file).not.toMatch(/VERIFICATION_REQUEST|Phonefactor\/verify|onewaysms/);
    }
  });
});

describe("sessie uit de browser", () => {
  // Zoals "Copy all as cURL (bash)" van Chrome het schrijft: per aanvraag een
  // opdracht, gescheiden door " ;", met de cookies in -b. De waarden zijn verzonnen.
  const chrome = [
    "curl 'https://login.myxtra.be/dcsxtraprod.onmicrosoft.com/B2C_1A_stepup_hinted/oauth2/v2.0/authorize?p=x' \\",
    "  -H 'accept: text/html' \\",
    "  -b 'x-ms-cpim-sso:dcsxtraprod.onmicrosoft.com_0=oud; x-ms-cpim-dc=frc' \\",
    "  -H 'user-agent: Mozilla/5.0' ;",
    "curl 'https://www.google.com/recaptcha/api.js' -b 'NID=geheim-van-google' ;",
    "curl 'https://login.myxtra.be/dcsxtraprod.onmicrosoft.com/B2C_1A_stepup_hinted/api/SelfAsserted/confirmed' \\",
    "  -b $'x-ms-cpim-sso:dcsxtraprod.onmicrosoft.com_0=nieuw\\u0021; x-ms-cpim-trans=abc' ;",
    "curl 'https://profiel.mijnxtra.be/receipts' \\",
    "  -H 'cookie: __session=eyJ.sessie; lang=nl' \\",
    "  --compressed",
  ].join("\n");

  it("leest het adres en de cookies uit elke opdracht", () => {
    const requests = parseCurlRequests(chrome);
    expect(requests.map((request) => new URL(request.url).hostname)).toEqual([
      "login.myxtra.be",
      "www.google.com",
      "login.myxtra.be",
      "profiel.mijnxtra.be",
    ]);
    expect(requests[2].cookie).toBe("x-ms-cpim-sso:dcsxtraprod.onmicrosoft.com_0=nieuw!; x-ms-cpim-trans=abc");
    expect(requests[3].cookie).toBe("__session=eyJ.sessie; lang=nl");
  });

  it("houdt enkel Xtra over, met de laatste waarde van elke cookie", () => {
    const session = browserSessionFromText(chrome);
    expect(session.counts).toEqual({ "login.myxtra.be": 3, "profiel.mijnxtra.be": 2 });
    expect(session.hasLoginSession).toBe(true);
    expect(session.jar.find((cookie) => cookie.name.startsWith("x-ms-cpim-sso"))?.value).toBe("nieuw!");
    expect(session.jar.some((cookie) => cookie.name === "NID")).toBe(false);
    expect(cookieHeader(session.jar, "https://profiel.mijnxtra.be/receipts")).toBe("__session=eyJ.sessie; lang=nl");
  });

  it("aanvaardt ook Firefox (Cookie-header met hoofdletter, dubbele aanhalingstekens)", () => {
    const firefox = 'curl "https://profiel.mijnxtra.be/receipts" -H "Cookie: __session=abc\\"d" -H "Accept: */*"';
    expect(browserSessionFromText(firefox).jar).toMatchObject([{ name: "__session", value: 'abc"d', domain: "profiel.mijnxtra.be" }]);
  });

  it("leest een HAR, met de Set-Cookie van de aanmelding erbij (Safari, Firefox)", () => {
    const har = JSON.stringify({
      log: {
        entries: [
          {
            startedDateTime: "2026-11-30T13:00:02.000Z",
            request: { url: "https://profiel.mijnxtra.be/receipts", headers: [{ name: "Cookie", value: "__session=profiel" }], cookies: [] },
            response: { headers: [] },
          },
          {
            startedDateTime: "2026-11-30T13:00:01.000Z",
            request: {
              url: "https://login.myxtra.be/dcsxtraprod.onmicrosoft.com/B2C_1A_signin/api/CombinedSigninAndSignup/confirmed",
              headers: [],
              cookies: [{ name: "x-ms-cpim-trans", value: "t" }],
            },
            response: {
              headers: [
                { name: "Set-Cookie", value: "x-ms-cpim-sso:dcsxtraprod.onmicrosoft.com_0=sso; path=/; secure; HttpOnly" },
                { name: "set-cookie", value: "x-ms-cpim-trans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" },
              ],
            },
          },
          { startedDateTime: "2026-11-30T13:00:00.000Z", request: { url: "https://www.google.com/x", cookies: [{ name: "NID", value: "n" }] }, response: {} },
        ],
      },
    });
    const session = browserSessionFromText(har);
    expect(session.hasLoginSession).toBe(true);
    expect(session.counts).toEqual({ "login.myxtra.be": 1, "profiel.mijnxtra.be": 1 });
    expect(cookieHeader(session.jar, "https://login.myxtra.be/x")).toBe("x-ms-cpim-sso:dcsxtraprod.onmicrosoft.com_0=sso");
  });

  it("zegt wanneer de blijvende sessie van de aanmelding ontbreekt", () => {
    const session = browserSessionFromText("curl 'https://profiel.mijnxtra.be/receipts' -b '__session=x'");
    expect(session.hasLoginSession).toBe(false);
    expect(browserSessionFromText("dit is geen curl").jar).toEqual([]);
    expect(browserSessionFromText("curl 'http://profiel.mijnxtra.be/' -b 'a=b'").jar).toEqual([]);
  });
});
