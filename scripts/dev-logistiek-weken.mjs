/**
 * Testdata voor de uitleendienst op **dev**: drie drukke weken vanaf de maandag
 * van deze week, met evenementen, aanvragen voor materiaal uit de loods, het
 * depot van de provincie en het flesserke, en ritten. Met opzet overlappend:
 * aanvragen die samen meer vragen dan er is, en ritten die op hetzelfde
 * voertuig botsen, zodat Logikot, de kalender, de beslissingen per lijn en de
 * transportplanning iets te doen hebben.
 *
 * **Draaien** (op de server, in de logistiekcontainer: die draagt de env en de
 * Prisma-client):
 *
 *   cd ~/vtk-website-new
 *   docker compose -f infra/docker-compose.yml exec logistiek mkdir -p /app/scripts
 *   docker compose -f infra/docker-compose.yml cp scripts/dev-logistiek-weken.mjs logistiek:/app/scripts/
 *   docker compose -f infra/docker-compose.yml exec -w /app logistiek node scripts/dev-logistiek-weken.mjs
 *
 * Lokaal: `node scripts/dev-logistiek-weken.mjs` met de `.env` geladen.
 *
 * - `--reset` verwijdert precies wat dit script aanmaakte (alles met een id
 *   dat begint met `dev-logi-`), en niets anders.
 * - `--fresh` doet eerst `--reset` en maakt dan alles opnieuw aan, met de
 *   maandag van de week waarin je het draait als begin.
 *
 * Het weigert te draaien tegen iets dat niet dev of lokaal is: de enige
 * betrouwbare aanwijzing in de container is `LOGISTIEK_PUBLIC_URL`.
 *
 * **Er vertrekt geen mail.** Alles wordt rechtstreeks in de databank gezet,
 * zonder de acties van de app, en elke aanvraag en rit krijgt
 * `teamNotifiedAt`, zodat de gebundelde teammelding van de worker ze
 * overslaat. Aanvragers en chauffeurs zijn de fictieve prototype-accounts
 * (`@vtk.prototype`) en de testaccounts; nooit een echt lid. Wie niet bestaat,
 * wordt vervangen door de testaccount van Logistiek.
 *
 * Artikels zoekt het script op naam in de catalogus van dev; een artikel dat
 * er niet is, slaat het over met een melding.
 */
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const PREFIX = 'dev-logi-';
const LOODS = 'Loods VTK, Kasteelpark Arenberg';
const DEPOT = 'Uitleendienst provincie, Leuven';
const args = new Set(process.argv.slice(2));

// --- Enkel dev of lokaal -----------------------------------------------------

function guard() {
  const url = process.env.LOGISTIEK_PUBLIC_URL ?? '';
  let dbHost = '';
  try {
    dbHost = new URL(process.env.DATABASE_URL ?? '').hostname;
  } catch {
    dbHost = '';
  }
  const dev = /\/\/logistiek\.dev\.vtk\.be(\/|$)/.test(url);
  const local = ['localhost', '127.0.0.1'].includes(dbHost) && (url === '' || /\/\/(localhost|127\.0\.0\.1)[:/]/.test(url));
  if (!dev && !local) {
    console.error(`Gestopt: dit is geen dev of lokaal (LOGISTIEK_PUBLIC_URL=${url || 'leeg'}, databank op ${dbHost || '?'}).`);
    process.exit(1);
  }
  return dev ? 'dev' : 'lokaal';
}

const where = guard();
const prisma = new PrismaClient();

// --- Tijd: alles in Brusselse tijd, vanaf de maandag van deze week ----------

const TZ = 'Europe/Brussels';
const now = new Date();

function brusselsParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}`, weekday: get('weekday') };
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const today = brusselsParts(now);
const MONDAY = (() => {
  const base = new Date(`${today.date}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() - WEEKDAYS.indexOf(today.weekday));
  return base;
})();

/** De datum `offset` dagen na de maandag van deze week, als `YYYY-MM-DD`. */
function dayString(offset) {
  const date = new Date(MONDAY);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** Een `@db.Date`-kolom: middernacht UTC van die dag. */
function dateOnly(offset) {
  return new Date(`${dayString(offset)}T00:00:00.000Z`);
}

/** Een tijdstip op dag `offset` om `hm` in Brussel (zomer- of wintertijd). */
function at(offset, hm) {
  const date = dayString(offset);
  for (const zone of ['+01:00', '+02:00']) {
    const candidate = new Date(`${date}T${hm}:00${zone}`);
    if (brusselsParts(candidate).time === hm) return candidate;
  }
  return new Date(`${date}T${hm}:00+01:00`);
}

/** Nooit in de toekomst: een aanmaak- of beslisdatum die nog moet komen, wordt nu. */
function past(date) {
  return date.getTime() > now.getTime() ? new Date(now.getTime() - 60_000) : date;
}

function id(kind) {
  const random = randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x');
  return `${PREFIX}${kind}-${random}`;
}

// --- Opruimen ----------------------------------------------------------------

async function reset() {
  const startsWith = { startsWith: PREFIX };
  const payments = await prisma.uitleenPayment.deleteMany({
    where: { OR: [{ reservationId: startsWith }, { transportBookingId: startsWith }] },
  });
  const notices = await prisma.uitleenTeamNotice.deleteMany({ where: { requestId: startsWith } });
  const rides = await prisma.uitleenTransportBooking.deleteMany({ where: { id: startsWith } });
  const requests = await prisma.uitleenReservation.deleteMany({ where: { id: startsWith } });
  const events = await prisma.uitleenEvent.deleteMany({ where: { id: startsWith } });
  console.log(
    `Opgeruimd: ${events.count} evenementen, ${requests.count} aanvragen, ${rides.count} ritten` +
      (payments.count || notices.count ? `, ${payments.count} betalingen, ${notices.count} meldingen` : '') +
      '.'
  );
}

// --- Wat er al is: accounts, posten, catalogus -------------------------------

const warnings = [];

async function lookups() {
  const [users, groups, vehicles, items, flesserke, depot] = await Promise.all([
    prisma.user.findMany({
      where: { OR: [{ email: { endsWith: '@vtk.prototype' } }, { id: { startsWith: 'test-user-' } }] },
      select: { id: true, name: true },
    }),
    prisma.group.findMany({ select: { id: true, code: true } }),
    prisma.uitleenVehicle.findMany({ select: { id: true, code: true, pricingMode: true, rateCents: true } }),
    prisma.uitleenItem.findMany({
      // De weken gaan over Logistiek; het Theokot heeft eigen aanvragen.
      where: { active: true, owner: 'LOGISTIEK' },
      select: { id: true, name: true, quantity: true, priceCents: true, depositCents: true },
      orderBy: { quantity: 'desc' },
    }),
    prisma.uitleenFlesserkeItem.findMany({
      where: { active: true },
      select: { id: true, name: true, quantity: true },
      orderBy: { quantity: 'desc' },
    }),
    prisma.provincieItem.findMany({ select: { id: true, rentMagicId: true, name: true } }),
  ]);
  const fallback = users.find((user) => user.id === 'test-user-logistiek')?.id;
  if (!fallback) throw new Error('De testaccount van Logistiek (test-user-logistiek) ontbreekt.');
  const firstByName = (rows) => {
    const map = new Map();
    for (const row of rows) if (!map.has(row.name)) map.set(row.name, row);
    return map;
  };
  return {
    user(name) {
      const found = users.find((user) => user.name === name || user.id === name);
      if (!found) warnings.push(`Account "${name}" niet gevonden: de testaccount van Logistiek in de plaats.`);
      return found?.id ?? fallback;
    },
    group(code) {
      const found = groups.find((group) => group.code === code);
      if (!found) warnings.push(`Post ${code} niet gevonden.`);
      return found?.id ?? null;
    },
    vehicle(code) {
      const found = vehicles.find((vehicle) => vehicle.code === code);
      if (!found) warnings.push(`Voertuig ${code} niet gevonden: rit overgeslagen.`);
      return found ?? null;
    },
    items: firstByName(items),
    flesserke: firstByName(flesserke),
    depot: new Map(depot.map((row) => [row.rentMagicId, row])),
  };
}

// --- De weken ----------------------------------------------------------------

/*
 * Dagen tellen vanaf de maandag van deze week: 0 = maandag, 7 = de maandag
 * erna, -3 = vrijdag van vorige week. Elk evenement heeft zijn aanvragen en
 * ritten bij zich. Een lijn is [naam, aantal] of een object met `requested`
 * (het lid vroeg meer), `status` (REJECTED) en `note`/`adminNote`.
 *
 * Wat bewust botst:
 * - Werflampen (7): Kerstmarkt 4 en Kerstloop 3; het kerstdiner krijgt er
 *   geen meer (lijn geweigerd).
 * - Statief speaker (6): Kerst-TD 4, en Kerstquiz en praesidiumfeest vragen er
 *   elk nog 2 voor dezelfde avond.
 * - Thermos (1): Blokontbijt heeft hem, de Nieuwjaarsduik vraagt hem ook.
 * - Verlengkabels 10m (26): Blokontbijt en Alma 3 samen 14, Revue vraagt er 14.
 * - Statafel (wit) (6): nieuwjaarsreceptie 6, Blokcafé vraagt er nog 4.
 * - Flesserke telt alles wat open staat: Cava (32), Peperkoek (6),
 *   Melkchocolade (15) en gemalen koffie (4) worden te krap.
 * - Ritten: het kerstdiner vraagt Angela de Kar terwijl die voor de Kerstmarkt
 *   rijdt, Halftime vraagt Den otto terwijl Kanweek terugkomt, de scouts
 *   vragen de Kar terwijl die van het Blokontbijt terugkomt.
 */
function weeks() {
  return [
    {
      name: 'Kerstcantus',
      group: 'ACTIVITEITEN',
      by: 'Noah Janssens',
      start: [0, '20:00'],
      end: [1, '01:00'],
      location: 'Zaal Lemmens, Lemmensinstituut',
      attendance: 180,
      note: 'Zaal pas open vanaf 17u.',
      requests: [
        {
          status: 'PICKED_UP',
          created: [-12, '21:14'],
          decided: [-10, '10:02'],
          pickup: [0, 'VOORMIDDAG'],
          return: [1, 'VOORMIDDAG'],
          pickedUp: [0, '10:20'],
          contact: ['Noah Janssens', '+32 470 11 22 33'],
          memberNote: 'De kannen graag proper; vorig jaar zaten er nog stickers op.',
          lines: [
            ['Cantuskannen (proper)', 24],
            ['Waterkannen (proper)', 12],
            ['Biertafels', 4],
            ['Verlengkabels 10m', 3],
            ['Eurosnoer kort', 4],
            ['Vuilbakken groot', 6],
          ],
          flesserke: [
            ['pils 5,2% bak', 10],
            ['Water', 12],
            ['PMD-zakken (los)', 20],
          ],
        },
        {
          // Twee keer ingediend: de tweede is afgewezen als dubbel.
          status: 'REJECTED',
          created: [-11, '08:40'],
          decided: [-10, '10:05'],
          pickup: [0, 'VOORMIDDAG'],
          return: [1, 'VOORMIDDAG'],
          adminNote: 'Dubbel met je eerste aanvraag voor de Kerstcantus; die is goedgekeurd.',
          lines: [
            ['Cantuskannen (proper)', 24],
            ['Biertafels', 4],
          ],
        },
      ],
      rides: [
        { vehicle: 'kar', status: 'APPROVED', leg: 'HEEN', start: [0, '13:30'], end: [0, '14:30'], driver: 'Arthur Claes', purpose: 'Cantusmateriaal naar Lemmens', cargo: '4 biertafels, kannen, vuilbakken' },
        { vehicle: 'kar', status: 'APPROVED', leg: 'TERUG', start: [1, '10:00'], end: [1, '11:00'], purpose: 'Cantusmateriaal terug naar de loods' },
      ],
    },
    {
      name: 'Kerstmarkt VTK-stand',
      group: 'COMMUNICATIE',
      by: 'Jonas Willems',
      start: [1, '10:00'],
      end: [2, '20:00'],
      location: 'Ladeuzeplein',
      attendance: 400,
      note: 'Stroom via de kast van de stad aan de bib; sleutel bij de dienst evenementen.',
      extra: [{ source: 'Theokot', name: 'Glühweinketel', quantity: 2, note: 'Emma brengt ze dinsdag om 9u' }],
      requests: [
        {
          status: 'APPROVED',
          created: [-14, '16:30'],
          decided: [-9, '11:15'],
          pickup: [1, 'VOORMIDDAG'],
          return: [3, 'VOORMIDDAG'],
          contact: ['Jonas Willems', '+32 471 20 30 40'],
          lines: [
            ['Tent (geen zijdoeken)', 2],
            ['Statafel (nieuw) + kar', 4],
            ['Herasdoeken VTK', 4],
            ['Verlengkabel 30m', 2],
            ['Werflampen (24W)', 4],
            ['VTK vlag 1.5x2m', 2],
            ['Statafelhoezen', 4],
          ],
          depot: [
            { rentMagicId: '023009', quantity: 3, warehouse: 'Leuven' },
            { rentMagicId: '202009', quantity: 6, warehouse: 'Leuven' },
          ],
          flesserke: [
            ['Peperkoek', 4],
            ['Melkchocolade', 10],
            ['Zwarte theezakjes', 40],
            ['suiker (zakjes voor koffie)', 100],
          ],
        },
      ],
      rides: [
        { vehicle: 'angela-de-kar', status: 'APPROVED', leg: 'HEEN', start: [1, '08:30'], end: [1, '10:00'], driver: 'Lotte Peeters', purpose: 'Tent, statafels en heras naar het Ladeuzeplein', helpers: 'Twee mensen van Communicatie helpen laden om 8u30' },
        { vehicle: 'angela-de-kar', status: 'APPROVED', leg: 'TERUG', start: [2, '20:00'], end: [2, '21:30'], driver: 'Arthur Claes', purpose: 'Alles terug van het Ladeuzeplein' },
      ],
    },
    {
      name: 'International Christmas Dinner',
      group: 'INTERNATIONAAL',
      by: 'Aisha Rahman',
      start: [1, '19:00'],
      end: [1, '23:00'],
      location: 'Alma 2, Sint-Andriesstraat',
      attendance: 120,
      requests: [
        {
          status: 'APPROVED',
          created: [-8, '13:05'],
          decided: [-6, '09:40'],
          pickup: [0, 'NAMIDDAG'],
          return: [2, 'VOORMIDDAG'],
          memberNote: 'We koken zelf voor 120 man; de gasvuren zijn het belangrijkste.',
          prepared: 3,
          lines: [
            ['Kookpotten groot', 3],
            { name: 'Gasvuren', quantity: 2, adminNote: 'Staan op TESTEN: eerst proberen in de loods.' },
            ['Schorten', 8],
            ['Tafelhoes kort', 10],
            ['Kaarsen + houders (Onderwijs)', 10],
            { name: 'Werflampen (24W)', quantity: 2, status: 'REJECTED', adminNote: 'Op: alle werflampen zijn al weg voor de Kerstmarkt en de Kerstloop.' },
          ],
          depot: [{ rentMagicId: '204903', quantity: 3, warehouse: 'Leuven' }],
          flesserke: [
            ['Pinot Grigio', 12],
            ['Spuitwater', 12],
            ['Water', 24],
          ],
        },
      ],
      rides: [
        // Botst met de heenrit van de Kerstmarkt (Angela de Kar, 8u30 tot 10u).
        { vehicle: 'angela-de-kar', status: 'REQUESTED', start: [1, '09:30'], end: [1, '11:00'], purpose: 'Kookgerief en tafelhoezen naar Alma 2', cargo: 'Kookpotten, gasvuren, tafelhoezen' },
      ],
    },
    {
      name: 'Kerstlunch partners',
      group: 'BEDRIJVENRELATIES',
      by: 'Mila Verbruggen',
      start: [1, '12:00'],
      end: [1, '15:00'],
      location: 'Faculty Club, Groot Begijnhof',
      attendance: 60,
      requests: [
        {
          status: 'APPROVED',
          created: [-15, '10:20'],
          decided: [-13, '14:00'],
          pickup: [0, 'NAMIDDAG'],
          return: [2, 'VOORMIDDAG'],
          prepared: 'all',
          lines: [
            ['VTKaraffen (BR/Dev)', 20],
            ['BR-toog', 1],
            ['Chique roll-up banner', 2],
            ['Statafel (wit)', 6],
            ['Statafelhoezen', 2],
          ],
          depot: [{ rentMagicId: '204904', quantity: 2, warehouse: 'Leuven' }],
          flesserke: [
            ['Cava brut', 18],
            ['Spuitwater', 12],
            ['Water', 12],
          ],
        },
      ],
      rides: [
        { vehicle: 'auto', status: 'APPROVED', leg: 'HEEN', start: [1, '10:00'], end: [1, '11:00'], driver: 'Arthur Claes', purpose: 'BR-toog en karaffen naar de Faculty Club' },
        { vehicle: 'auto', status: 'APPROVED', leg: 'TERUG', start: [1, '15:30'], end: [1, '16:30'], driver: 'Arthur Claes', purpose: 'Terug naar de loods' },
      ],
    },
    {
      name: 'Kerstloop',
      group: 'SPORT',
      by: 'Lucas Goossens',
      start: [1, '18:30'],
      end: [1, '21:00'],
      location: 'Arenbergpark, Heverlee',
      attendance: 250,
      note: 'Parcours van 5 km, start aan de kasteelpoort.',
      requests: [
        {
          status: 'APPROVED',
          created: [-10, '18:45'],
          decided: [-8, '12:30'],
          pickup: [1, 'NAMIDDAG'],
          return: [2, 'VOORMIDDAG'],
          lines: [
            ['Kegels', 6],
            ['Fakkels', 15],
            ['Homelle solar fakkels', 20],
            ['gele fluohesjes', 6],
            ['oranje fluohesjes', 5],
            ['Werflampen (24W)', 3],
          ],
          depot: [
            { rentMagicId: '252004', quantity: 1, warehouse: 'Leuven' },
            { rentMagicId: 'SET LS ACCU-1', quantity: 1, warehouse: 'Leuven' },
          ],
          flesserke: [
            ['Water', 12],
            ['Peperkoek', 2],
          ],
        },
      ],
      rides: [{ vehicle: 'bakfiets', status: 'APPROVED', start: [1, '16:00'], end: [1, '17:00'], purpose: 'Fakkels en hesjes naar de start' }],
    },
    {
      name: 'Fakbar Kerstquiz',
      group: 'FAKBAR',
      by: 'Emma Maes',
      start: [1, '20:00'],
      end: [1, '23:30'],
      location: 'Fakbar',
      attendance: 80,
      requests: [
        {
          status: 'REQUESTED',
          created: [-2, '22:10'],
          pickup: [1, 'NAMIDDAG'],
          return: [2, 'NAMIDDAG'],
          memberNote: 'Nieuwe aanvraag: de vorige had de verkeerde datum.',
          lines: [
            ['Microfoon', 2],
            ['Statief microfoon', 2],
            ['Statief speaker', 2],
          ],
          flesserke: [
            ['Paprika nuts', 10],
            ['zout chips klein', 20],
          ],
        },
        {
          status: 'CANCELLED',
          created: [-6, '19:30'],
          pickup: [8, 'NAMIDDAG'],
          return: [9, 'NAMIDDAG'],
          memberNote: 'Verkeerde datum, ik dien een nieuwe in.',
          lines: [
            ['Microfoon', 2],
            ['Statief speaker', 2],
          ],
        },
      ],
    },
    {
      name: 'Filmavond: Love Actually',
      group: 'CULTUUR',
      by: 'Sofia Martens',
      start: [0, '20:00'],
      end: [0, '23:00'],
      location: 'Auditorium 200C, Arenberg',
      attendance: 90,
      requests: [
        {
          status: 'APPROVED',
          created: [-7, '15:50'],
          decided: [-5, '10:10'],
          pickup: [0, 'NAMIDDAG'],
          return: [1, 'VOORMIDDAG'],
          lines: [
            ['Eurosnoer kort', 2],
            ['Verlengkabel 5m', 2],
            ['Quechua vouwstoelen', 6],
          ],
          depot: [{ rentMagicId: 'SET LS ACCU-2', quantity: 1, warehouse: 'Leuven' }],
          flesserke: [
            ['chips zout', 10],
            ['Limo', 6],
            ['Fuze tea peach Hibiscus', 6],
          ],
        },
      ],
    },
    {
      name: 'Praesidium-kerstfeest',
      group: 'GROEP5',
      by: 'Noah Janssens',
      start: [2, '19:00'],
      end: [2, '23:59'],
      location: 'Thermotechnisch Instituut, zaal De Molen',
      attendance: 40,
      requests: [
        {
          status: 'REQUESTED',
          created: [-1, '23:20'],
          pickup: [2, 'NAMIDDAG'],
          return: [3, 'NAMIDDAG'],
          collectGo: '40311872',
          memberNote: 'Chips en nootjes bestellen we bij Collect&Go; de rest graag uit het flesserke.',
          lines: [
            ['Statief speaker', 2],
            ['Hoge witte stoelen/ barkrukken', 10],
          ],
          flesserke: [
            ['Cava brut', 18],
            ['Gin klein', 16],
            ['Tonic', 32],
            ['paprika chips klein', 20],
            ['Paprika nuts', 10],
          ],
        },
      ],
    },
    {
      name: 'Kerst-TD',
      group: 'THEOKOT',
      by: 'Emma Maes',
      start: [2, '22:00'],
      end: [3, '04:00'],
      location: 'Theokot',
      attendance: 350,
      note: 'Depot van de provincie: Lotte haalt woensdagochtend op in Leuven.',
      extra: [{ source: 'Brouwerij Haacht', name: 'Tapinstallatie dubbel', quantity: 2, note: 'Geleverd met de vaten, woensdag 14u' }],
      requests: [
        {
          status: 'APPROVED',
          created: [-16, '20:05'],
          decided: [-12, '09:30'],
          pickup: [2, 'NAMIDDAG'],
          return: [3, 'NAMIDDAG'],
          contact: ['Emma Maes', '+32 472 55 66 77'],
          lines: [
            ['Par tri (+ flightcase)', 8],
            ['Statief speaker', 4],
            ['XLR kort', 6],
            ['XLR lang', 2],
            ['Bakfrigo', 2],
            ['Walkies', 6],
            ['Walkie oortjes', 6],
            ['Verlengkabel 20m', 3],
          ],
          depot: [
            { rentMagicId: 'SET COB', quantity: 1, warehouse: 'Leuven' },
            { rentMagicId: '027005', quantity: 1, warehouse: 'Leuven' },
            { rentMagicId: '023007', quantity: 2, warehouse: 'Leuven' },
          ],
          flesserke: [
            ['Stella Artois flesje', 240],
            ['Strongbow red berries', 24],
            { name: 'Gin klein', quantity: 12, requested: 16, adminNote: 'Nog 12 vrij naast het praesidiumfeest.' },
          ],
        },
      ],
      rides: [
        { vehicle: 'angela-de-kar', status: 'APPROVED', team: true, leg: 'HEEN', start: [2, '09:00'], end: [2, '11:30'], driver: 'Lotte Peeters', from: LOODS, to: DEPOT, purpose: 'Depot van de provincie ophalen in Leuven (COB-set, hazer, blinders)' },
        { vehicle: 'angela-de-kar', status: 'APPROVED', team: true, leg: 'TERUG', start: [4, '10:00'], end: [4, '12:00'], from: LOODS, to: DEPOT, purpose: 'Depot van de provincie terugbrengen in Leuven' },
      ],
    },
    {
      name: 'Revue repetitieweekend',
      werkgroep: 'Revue',
      by: 'Jonas Willems',
      start: [-3, '18:00'],
      end: [-1, '18:00'],
      location: 'Repetitiezaal Arenberg 3',
      attendance: 35,
      requests: [
        {
          // Afgehaald vrijdag, komt vandaag in de namiddag terug.
          status: 'PICKED_UP',
          created: [-14, '12:00'],
          decided: [-11, '16:20'],
          pickup: [-3, 'NAMIDDAG'],
          return: [0, 'NAMIDDAG'],
          pickedUp: [-3, '15:40'],
          lines: [
            ['Podiumelementen (laag)', 5],
            ['Microfoon', 3],
            ['Statief microfoon', 3],
            ['Spiegels', 6],
            ['Par tri (+ flightcase)', 4],
          ],
          flesserke: [
            ['Water', 12],
            ['Mini pizza crackers', 10],
          ],
        },
      ],
      rides: [
        { vehicle: 'den-otto', status: 'COMPLETED', leg: 'HEEN', start: [-3, '15:00'], end: [-3, '16:00'], driver: 'Arthur Claes', purpose: 'Podiumelementen naar Arenberg 3' },
        { vehicle: 'den-otto', status: 'APPROVED', leg: 'TERUG', start: [0, '14:00'], end: [0, '15:00'], driver: 'Arthur Claes', purpose: 'Podiumelementen terug naar de loods' },
      ],
    },
    {
      name: 'Mechanix LAN-party',
      werkgroep: 'Mechanix',
      by: 'Jonas Willems',
      start: [-2, '14:00'],
      end: [-1, '14:00'],
      location: 'CW-gebouw, pc-klassen',
      attendance: 60,
      requests: [
        {
          status: 'RETURNED',
          created: [-13, '17:35'],
          decided: [-10, '15:00'],
          pickup: [-3, 'NAMIDDAG'],
          return: [0, 'VOORMIDDAG'],
          pickedUp: [-3, '16:10'],
          returned: [0, '09:35'],
          lines: [
            ['Verlengkabels 10m', 12],
            ['Verlengkabel 5m', 6],
            ['Kattekoppen', 6],
            ['Vuilbakken groot', 4],
          ],
          flesserke: [
            { name: 'Fuze tea peach Hibiscus', quantity: 12, returned: 3 },
            { name: 'Corona Cero (fles)', quantity: 24, returned: 6 },
            { name: 'paprika chips klein', quantity: 12, returned: 0 },
          ],
        },
      ],
    },
    {
      name: 'Kanweek planningsweekend',
      werkgroep: 'Kanweek',
      by: 'Sam De Smet',
      start: [7, '12:00'],
      end: [9, '15:00'],
      location: 'Jeugdherberg De Blauwput, Leuven',
      attendance: 25,
      requests: [
        {
          status: 'REQUESTED',
          created: [-3, '20:40'],
          pickup: [7, 'VOORMIDDAG'],
          return: [10, 'VOORMIDDAG'],
          memberNote: 'We koken zelf drie dagen; liefst ook de BBQ als het droog is.',
          lines: [
            ['Kookpotten groot', 2],
            ['gasvuur butaan klein', 2],
            ['Quechua vouwstoelen', 6],
            ['Biertafels', 2],
            ['BBQ', 1],
            ['BBQ tang', 1],
          ],
          flesserke: [
            ['Spirelli', 7],
            ['rode bonen conservenblik', 10],
            ['Everyday tomatenpuree', 8],
            ['toiletpapier (rol)', 24],
            ['Vuilniszakken (los)', 10],
            ['Dessert gemalen koffie', 2],
          ],
        },
      ],
      rides: [
        { vehicle: 'den-otto', status: 'REQUESTED', leg: 'HEEN', start: [7, '10:00'], end: [7, '12:00'], purpose: 'Kookgerief en eten naar De Blauwput' },
        { vehicle: 'den-otto', status: 'REQUESTED', leg: 'TERUG', start: [9, '15:00'], end: [9, '17:00'], purpose: 'Terug naar de loods' },
      ],
    },
    {
      name: 'Halftime skireis: vertrek',
      werkgroep: 'Halftime',
      by: 'Lucas Goossens',
      start: [9, '18:00'],
      location: 'Busstation Leuven',
      attendance: 48,
      requests: [
        {
          status: 'APPROVED',
          created: [-9, '11:25'],
          decided: [-7, '17:45'],
          pickup: [9, 'VOORMIDDAG'],
          return: [18, 'VOORMIDDAG'],
          lines: [
            ['Walkies', 4],
            ['Walkie oortjes', 4],
            ['batterijen  AA', 12],
          ],
        },
      ],
      rides: [
        { vehicle: 'angela-de-kar', status: 'REJECTED', start: [9, '14:00'], end: [9, '18:00'], purpose: 'Bagage en skimateriaal naar het busstation', adminNote: 'Angela staat die week in onderhoud; vraag Den otto.' },
        // Botst met de terugrit van Kanweek (Den otto, 15u tot 17u).
        { vehicle: 'den-otto', status: 'REQUESTED', start: [9, '14:00'], end: [9, '18:00'], purpose: 'Bagage en skimateriaal naar het busstation', cargo: '48 skizakken' },
      ],
    },
    {
      name: 'Nieuwjaarsduik',
      group: 'SPORT',
      by: 'Lucas Goossens',
      start: [11, '14:00'],
      end: [11, '16:30'],
      location: 'Provinciedomein Kessel-Lo, vijver',
      attendance: 70,
      requests: [
        {
          status: 'REQUESTED',
          created: [-1, '16:05'],
          pickup: [10, 'VOORMIDDAG'],
          return: [14, 'VOORMIDDAG'],
          memberNote: 'Warme thee en koffie voor na de duik.',
          lines: [
            ['Tent (geen zijdoeken)', 1],
            ['Thermos', 1],
            ['gele fluohesjes', 4],
          ],
          depot: [{ rentMagicId: '204902', quantity: 1 }],
          flesserke: [
            ['Zwarte theezakjes', 40],
            ['Oploskoffie gold', 2],
            ['suiker (zakjes voor koffie)', 40],
            ['Melkchocolade', 6],
          ],
        },
      ],
    },
    {
      name: 'Blokontbijt (week 1)',
      group: 'ONDERWIJS',
      by: 'Sam De Smet',
      start: [14, '07:30'],
      end: [18, '10:00'],
      location: 'Agora, Arenbergcampus',
      attendance: 200,
      note: 'Elke ochtend van 7u30 tot 10u; de kar blijft de hele week in de Agora.',
      requests: [
        {
          status: 'APPROVED',
          created: [-11, '09:15'],
          decided: [-6, '15:30'],
          pickup: [9, 'NAMIDDAG'],
          return: [18, 'NAMIDDAG'],
          lines: [
            ['Statafel (nieuw) + kar', 4],
            ['Thermos', 1],
            { name: 'Perculator', quantity: 1, adminNote: 'Staat op TESTEN; neem de thermos als reserve.' },
            ['plateaus', 6],
            ['Tafelhoes kort', 4],
            ['Verlengkabels 10m', 2],
          ],
          flesserke: [
            ['Koffiefilters', 50],
            ['Dessert gemalen koffie', 4],
            ['suiker (zakjes voor koffie)', 200],
            { name: 'Hazelnootpasta duochoco', quantity: 4, requested: 6, adminNote: 'Meer is er niet.' },
            ['Aardbeienconfituur', 2],
            ['Zwarte theezakjes', 60],
          ],
        },
      ],
      rides: [
        { vehicle: 'kar', status: 'APPROVED', leg: 'HEEN', start: [9, '14:00'], end: [9, '15:00'], purpose: 'Statafels en ontbijtspullen naar de Agora' },
        { vehicle: 'kar', status: 'APPROVED', leg: 'TERUG', start: [18, '11:00'], end: [18, '12:00'], purpose: 'Terug naar de loods' },
      ],
    },
    {
      name: 'Blokcafé',
      group: 'FAKBAR',
      by: 'Emma Maes',
      start: [14, '10:00'],
      end: [17, '22:00'],
      location: 'Fakbar',
      attendance: 150,
      requests: [
        {
          status: 'REQUESTED',
          created: [-2, '14:45'],
          pickup: [14, 'VOORMIDDAG'],
          return: [18, 'VOORMIDDAG'],
          lines: [
            ['Statafel (wit)', 4],
            ['Hoge witte stoelen/ barkrukken', 6],
          ],
          flesserke: [
            ['Water', 24],
            ['Fuze tea peach Hibiscus', 12],
            ['Koffie pads (dolce gusto machine)', 32],
            ['Melkchocolade', 10],
            ['Cookies triple chocolate', 8],
          ],
        },
      ],
    },
    {
      name: 'Studeerruimte Alma 3',
      group: 'ONDERWIJS',
      by: 'Sam De Smet',
      start: [14, '08:00'],
      end: [18, '22:00'],
      location: 'Alma 3, Heverlee',
      attendance: 300,
      requests: [
        {
          status: 'APPROVED',
          created: [-12, '10:00'],
          decided: [-9, '09:20'],
          pickup: [14, 'VOORMIDDAG'],
          return: [18, 'NAMIDDAG'],
          lines: [
            ['Verlengkabels 10m', 12],
            ['Verlengkabel 5m', 6],
            ['Kattekoppen', 4],
            ['Vuilbakken groot', 6],
          ],
        },
      ],
    },
    {
      name: 'Cultuur: Blokwandeling',
      group: 'CULTUUR',
      by: 'Sofia Martens',
      start: [16, '13:00'],
      end: [16, '15:00'],
      location: 'Start aan de Abdij van Park',
      attendance: 40,
      requests: [
        {
          status: 'REQUESTED',
          created: [-1, '10:30'],
          pickup: [16, 'VOORMIDDAG'],
          return: [17, 'VOORMIDDAG'],
          depot: [{ rentMagicId: 'SET LS ACCU-1', quantity: 1 }],
          flesserke: [
            ['Water', 12],
            ['Peperkoek', 4],
          ],
        },
      ],
    },
    {
      name: 'Nieuwjaarsreceptie partners',
      group: 'BEDRIJVENRELATIES',
      by: 'Mila Verbruggen',
      start: [17, '18:00'],
      end: [17, '21:00'],
      location: 'Faculty Club, Groot Begijnhof',
      attendance: 90,
      requests: [
        {
          status: 'APPROVED',
          created: [-13, '09:50'],
          decided: [-8, '14:40'],
          pickup: [16, 'NAMIDDAG'],
          return: [18, 'VOORMIDDAG'],
          lines: [
            ['VTKaraffen (BR/Dev)', 20],
            ['Statafel (wit)', 6],
            ['Chique roll-up banner', 2],
            ['BR-toog', 1],
          ],
          depot: [
            { rentMagicId: '204904', quantity: 2, warehouse: 'Leuven' },
            { rentMagicId: '204903', quantity: 2, warehouse: 'Leuven' },
          ],
          flesserke: [
            ['Cava brut', 12],
            ['Pinot Grigio', 8],
          ],
        },
      ],
      rides: [
        { vehicle: 'angela-de-kar', status: 'APPROVED', team: true, start: [16, '09:00'], end: [16, '11:00'], driver: 'Lotte Peeters', from: LOODS, to: DEPOT, purpose: 'Depot van de provincie ophalen in Leuven (glazen voor de nieuwjaarsreceptie)' },
        { vehicle: 'auto', status: 'APPROVED', leg: 'HEEN', start: [17, '16:00'], end: [17, '17:00'], driver: 'Arthur Claes', purpose: 'Toog, karaffen en glazen naar de Faculty Club' },
        { vehicle: 'auto', status: 'APPROVED', leg: 'TERUG', start: [17, '21:30'], end: [17, '22:30'], purpose: 'Terug naar de loods' },
      ],
    },
    {
      name: 'Revue repetitie',
      werkgroep: 'Revue',
      by: 'Jonas Willems',
      start: [17, '19:00'],
      end: [17, '23:00'],
      location: 'Repetitiezaal Arenberg 3',
      attendance: 35,
      requests: [
        {
          status: 'REQUESTED',
          created: [-1, '21:55'],
          pickup: [17, 'NAMIDDAG'],
          return: [18, 'VOORMIDDAG'],
          lines: [
            ['Verlengkabels 10m', 14],
            ['Microfoon', 3],
            ['Statief microfoon', 3],
            ['Par tri (+ flightcase)', 4],
          ],
        },
      ],
    },
    {
      // Een externe aanvraag hangt niet aan een evenement van VTK.
      name: null,
      extern: 'Scouts Sint-Pieter Heverlee',
      by: 'test-user-it',
      requests: [
        {
          status: 'REQUESTED',
          eventName: 'Nieuwjaarsfeest scouts',
          eventLocation: 'Scoutslokaal Sint-Pieter, Heverlee',
          created: [-2, '18:20'],
          pickup: [18, 'NAMIDDAG'],
          return: [21, 'VOORMIDDAG'],
          contact: ['Ruben Vermeulen', '+32 470 98 76 54'],
          lines: [
            ['Biertafels', 4],
            ['Statafel (nieuw) + kar', 6],
            ['Werflampen (24W)', 4],
            ['Verlengkabel 20m', 2],
          ],
        },
      ],
      rides: [
        // Botst met de terugrit van het Blokontbijt (de Kar, 11u tot 12u).
        { vehicle: 'kar', status: 'REQUESTED', start: [18, '11:30'], end: [18, '12:30'], purpose: 'Tafels en statafels naar het scoutslokaal', to: 'Scoutslokaal Sint-Pieter, Heverlee' },
      ],
    },
    {
      // Een rit zonder evenement of aanvraag.
      name: null,
      group: 'IT',
      by: 'Jonas Willems',
      requests: [],
      rides: [
        { vehicle: 'auto', status: 'REQUESTED', start: [16, '13:00'], end: [16, '15:00'], purpose: 'Oude pc\u2019s naar het recyclagepark', cargo: '6 torens en 4 schermen', to: 'Recyclagepark Leuven' },
      ],
    },
  ];
}

// --- Aanmaken ----------------------------------------------------------------

const TEAM = ['test-user-logistiek', 'Arthur Claes', 'Lotte Peeters'];

async function create() {
  const existing = await prisma.uitleenEvent.count({ where: { id: { startsWith: PREFIX } } });
  if (existing > 0) {
    console.error(`Er staan al ${existing} evenementen van dit script. Draai met --fresh om opnieuw te beginnen, of --reset om op te ruimen.`);
    process.exit(1);
  }
  const look = await lookups();
  const team = TEAM.map((name) => look.user(name));
  const pickTeam = (index) => team[index % team.length];
  const counts = { events: 0, requests: 0, lines: 0, depot: 0, flesserke: 0, rides: 0 };
  let teamIndex = 0;

  for (const spec of weeks()) {
    const requesterId = look.user(spec.by);
    const groupId = spec.group ? look.group(spec.group) : null;
    const requester = spec.extern
      ? { requesterType: 'EXTERN', groupId: null, requesterName: spec.extern }
      : spec.werkgroep
        ? { requesterType: 'WERKGROEP', groupId: null, requesterName: spec.werkgroep }
        : { requesterType: 'INTERN', groupId, requesterName: null };

    let event = null;
    if (spec.name) {
      event = await prisma.uitleenEvent.create({
        data: {
          id: id('evt'),
          name: spec.name,
          location: spec.location ?? null,
          startAt: at(...spec.start),
          endAt: spec.end ? at(...spec.end) : null,
          groupId: spec.group ? groupId : null,
          createdById: requesterId,
          expectedAttendance: spec.attendance ?? null,
          note: spec.note ?? null,
          createdAt: past(at(spec.requests[0]?.created?.[0] ?? -7, '09:00')),
          extraItems: spec.extra
            ? {
                create: spec.extra.map((extra) => ({
                  source: extra.source,
                  itemName: extra.name,
                  quantity: extra.quantity,
                  note: extra.note ?? null,
                  createdById: team[0],
                })),
              }
            : undefined,
        },
      });
      counts.events += 1;
    }

    const reservationIds = [];
    for (const request of spec.requests) {
      const actor = pickTeam(teamIndex++);
      const created = past(at(request.created[0], request.created[1]));
      const decided = request.decided ? past(at(...request.decided)) : null;
      const pickedUp = request.pickedUp ? past(at(...request.pickedUp)) : null;
      const returned = request.returned ? past(at(...request.returned)) : null;
      const status = request.status;
      const approvedLike = ['APPROVED', 'PICKED_UP', 'RETURNED'].includes(status);
      const lineStatusFor = (explicit) =>
        explicit ?? (approvedLike ? 'APPROVED' : status === 'REJECTED' ? 'REJECTED' : 'REQUESTED');

      // Materiaal uit de loods.
      const lines = [];
      for (const raw of request.lines ?? []) {
        const line = Array.isArray(raw) ? { name: raw[0], quantity: raw[1] } : raw;
        const item = look.items.get(line.name);
        if (!item) {
          warnings.push(`Materiaal "${line.name}" niet in de catalogus (${spec.name ?? spec.extern ?? spec.group}).`);
          continue;
        }
        lines.push({ ...line, item, lineStatus: lineStatusFor(line.status) });
      }
      // Klaar en Mee (Logikot): afgehaald is alles mee; vandaag af te halen is
      // een deel klaargezet.
      const preparedCount = request.prepared === 'all' ? lines.length : (request.prepared ?? 0);
      const checks = (index, lineStatus) => {
        if (lineStatus === 'REJECTED') return {};
        if (pickedUp) {
          const preparedAt = new Date(pickedUp.getTime() - 50 * 60_000);
          return { preparedAt, preparedById: actor, takenAt: pickedUp, takenById: actor };
        }
        if (index < preparedCount) return { preparedAt: past(at(0, '10:45')), preparedById: actor };
        return {};
      };

      const flesserke = [];
      for (const raw of request.flesserke ?? []) {
        const line = Array.isArray(raw) ? { name: raw[0], quantity: raw[1] } : raw;
        const item = look.flesserke.get(line.name);
        if (!item) {
          warnings.push(`Flesserke "${line.name}" niet in de catalogus (${spec.name}).`);
          continue;
        }
        flesserke.push({ ...line, item, lineStatus: lineStatusFor(line.status) });
      }

      const depot = [];
      for (const line of request.depot ?? []) {
        const item = look.depot.get(line.rentMagicId);
        if (!item) {
          warnings.push(`Depotartikel ${line.rentMagicId} niet gevonden (${spec.name}).`);
          continue;
        }
        depot.push({ ...line, item, lineStatus: lineStatusFor(line.status) });
      }

      const counted = lines.filter((line) => line.lineStatus !== 'REJECTED');
      const totalPriceCents = counted.reduce((sum, line) => sum + line.item.priceCents * line.quantity, 0);
      const totalDepositCents = counted.reduce((sum, line) => sum + line.item.depositCents * line.quantity, 0);

      const reservation = await prisma.uitleenReservation.create({
        data: {
          id: id('res'),
          userId: requesterId,
          status,
          ...requester,
          eventId: event?.id ?? null,
          eventName: event?.name ?? request.eventName,
          eventLocation: event?.location ?? request.eventLocation ?? null,
          eventStart: event?.startAt ?? null,
          expectedAttendance: spec.attendance ?? null,
          contactName: request.contact?.[0] ?? null,
          contactPhone: request.contact?.[1] ?? null,
          pickupDate: dateOnly(request.pickup[0]),
          pickupPart: request.pickup[1],
          returnDate: dateOnly(request.return[0]),
          returnPart: request.return[1],
          memberNote: request.memberNote ?? null,
          adminNote: request.adminNote ?? null,
          totalPriceCents,
          totalDepositCents,
          collectGoOrderNumber: request.collectGo ?? null,
          decidedAt: decided,
          decidedById: decided ? actor : null,
          requesterSeenAt: decided ? past(new Date(decided.getTime() + 3 * 3600_000)) : null,
          pickedUpAt: pickedUp,
          pickedUpById: pickedUp ? actor : null,
          returnedAt: returned,
          returnedById: returned ? team[0] : null,
          // De worker meldt enkel wat nog niet gemeld is: dit is al "gemeld".
          teamNotifiedAt: new Date(Math.min(created.getTime() + 60 * 60_000, now.getTime())),
          createdAt: created,
          lines: {
            create: lines.map((line, index) => ({
              itemId: line.item.id,
              itemName: line.item.name,
              quantity: line.quantity,
              requestedQuantity: line.requested ?? null,
              unitPriceCents: line.item.priceCents,
              unitDepositCents: line.item.depositCents,
              note: line.note ?? null,
              adminNote: line.adminNote ?? null,
              lineStatus: line.lineStatus,
              ...checks(index, line.lineStatus),
            })),
          },
          flesserkeLines: {
            create: flesserke.map((line, index) => ({
              flesserkeItemId: line.item.id,
              itemName: line.item.name,
              quantity: line.quantity,
              requestedQuantity: line.requested ?? line.quantity,
              returnedQuantity: returned ? (line.returned ?? 0) : null,
              adminNote: line.adminNote ?? null,
              lineStatus: line.lineStatus,
              ...checks(index + lines.length, line.lineStatus),
            })),
          },
          depotLines: {
            create: depot.map((line) => ({
              provincieItemId: line.item.id,
              itemName: line.item.name,
              rentMagicId: line.item.rentMagicId,
              quantity: line.quantity,
              lineStatus: line.lineStatus,
              warehouse: line.lineStatus === 'APPROVED' ? (line.warehouse ?? 'Leuven') : null,
              orderedAt: line.lineStatus === 'APPROVED' && decided ? past(new Date(decided.getTime() + 26 * 3600_000)) : null,
              orderedById: line.lineStatus === 'APPROVED' && decided ? team[2] : null,
              ...(pickedUp
                ? { preparedAt: new Date(pickedUp.getTime() - 50 * 60_000), preparedById: actor, takenAt: pickedUp, takenById: actor }
                : {}),
            })),
          },
        },
      });
      reservationIds.push(reservation.id);
      counts.requests += 1;
      counts.lines += lines.length;
      counts.flesserke += flesserke.length;
      counts.depot += depot.length;
    }

    // Ritten: heen en terug delen een tripGroupId.
    const rides = spec.rides ?? [];
    const legs = rides.filter((ride) => ride.leg);
    const tripGroupId = legs.length === 2 ? id('trip') : null;
    for (const ride of rides) {
      const vehicle = look.vehicle(ride.vehicle);
      if (!vehicle) continue;
      const actor = pickTeam(teamIndex++);
      const start = at(...ride.start);
      const created = past(new Date(Math.min(start.getTime() - 9 * 24 * 3600_000, now.getTime() - 2 * 24 * 3600_000)));
      const decidedStatus = ['APPROVED', 'REJECTED', 'COMPLETED'].includes(ride.status);
      const decided = decidedStatus ? past(new Date(created.getTime() + 30 * 3600_000)) : null;
      const byTeam = Boolean(ride.team);
      await prisma.uitleenTransportBooking.create({
        data: {
          id: id('rit'),
          userId: byTeam ? team[0] : requesterId,
          vehicleId: vehicle.id,
          status: ride.status,
          ...(byTeam ? { requesterType: 'INTERN', groupId: look.group('LOGISTIEK'), requesterName: null } : requester),
          startAt: start,
          endAt: at(...ride.end),
          eventId: event?.id ?? null,
          eventName: event?.name ?? spec.requests[0]?.eventName ?? null,
          reservationId: reservationIds[0] ?? null,
          purpose: ride.purpose,
          cargoNote: ride.cargo ?? null,
          pickupAddress: ride.from ?? (ride.leg === 'TERUG' ? (spec.location ?? null) : LOODS),
          destination: ride.to ?? (ride.leg === 'TERUG' ? LOODS : (spec.location ?? null)),
          helpersNote: ride.helpers ?? null,
          tripGroupId: ride.leg && tripGroupId ? tripGroupId : null,
          tripLeg: ride.leg && tripGroupId ? ride.leg : null,
          driverId: ride.driver ? look.user(ride.driver) : null,
          plannedByTeam: byTeam,
          pricingMode: vehicle.pricingMode,
          rateCents: vehicle.rateCents,
          priceCents: vehicle.pricingMode === 'FREE' ? 0 : null,
          adminNote: ride.adminNote ?? null,
          decidedAt: decided,
          decidedById: decided ? actor : null,
          completedAt: ride.status === 'COMPLETED' ? past(at(ride.end[0], ride.end[1])) : null,
          completedById: ride.status === 'COMPLETED' ? (ride.driver ? look.user(ride.driver) : actor) : null,
          requesterSeenAt: decided,
          teamNotifiedAt: new Date(Math.min(created.getTime() + 3600_000, now.getTime())),
          createdAt: created,
        },
      });
      counts.rides += 1;
    }
  }

  console.log(
    `Aangemaakt (${where}, vanaf maandag ${dayString(0)} tot zondag ${dayString(20)}): ` +
      `${counts.events} evenementen, ${counts.requests} aanvragen met ${counts.lines} lijnen uit de loods, ` +
      `${counts.depot} uit het depot en ${counts.flesserke} flesserke, en ${counts.rides} ritten.`
  );
}

try {
  if (args.has('--reset') || args.has('--fresh')) await reset();
  if (!args.has('--reset')) await create();
  for (const warning of [...new Set(warnings)]) console.warn(`Let op: ${warning}`);
} finally {
  await prisma.$disconnect();
}
