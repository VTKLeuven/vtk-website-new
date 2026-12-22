import { expect, type Page, test } from '@playwright/test';
import { db, FLESSERKE } from './support/data';
import { gotoReady, loginAs, shot } from './support/session';

/**
 * Het overschot van een Collect&Go-bestelling scannen (M31): Alice (Logistiek)
 * opent de bestelling van een evenement, kiest "Overschot scannen" en zet wat
 * over is in het flesserke. Een onbekende code koppelt ze aan een product van
 * de bestelling; dezelfde code nog eens scannen telt er één bij; de
 * vervaldatum tikt ze als zes cijfers en Enter voegt toe.
 *
 * De scanner is een USB-scanner zoals Playwright hem nadoet: de cijfers zeer
 * snel na elkaar en een Enter, eerst in het scanveld, daarna terwijl de focus
 * in het datumveld staat. De bestelmail is een eigen rij, zoals de poller ze
 * zou bewaren; de test praat nooit met Collect&Go.
 */

const RUN = Date.now().toString(36).slice(-5);
const EVENT = `E2E Livecantus ${RUN}`;
// Elf cijfers die met 9 beginnen: geen echte bestelling in de gedeelde databank.
const NUMBER = `9${String(Date.now()).slice(-10)}`;
const COLA_LINE = 'E2E Cola 6x1,5L';
const NUTS_LINE = `E2E Nootjes ${RUN} 200g`;

/** Een geldige EAN-13 in het bereik 20-29 (enkel binnen een winkel): nooit een echt product. */
function ean13(prefix: string): string {
  const body = `${prefix}${String(Date.now()).slice(-10)}`.slice(0, 12);
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}
const COLA_CODE = ean13('29');
const NUTS_CODE = ean13('28');

/** Een vervaldatum ruim in de toekomst, als de zes cijfers die je intikt en zoals het scherm ze toont. */
function expiryIn(days: number) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(date).split('-');
  return { typed: `${day}${month}${year.slice(2)}`, shown: `${day}/${month}/${year}`, iso: `${year}-${month}-${day}` };
}
const EXPIRY = expiryIn(120);

const ids: { event: string; order: string; cola: string } = { event: '', order: '', cola: '' };

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const prisma = db();
  const cola = await prisma.uitleenFlesserkeItem.findFirstOrThrow({ where: { name: FLESSERKE.cola }, select: { id: true } });
  ids.cola = cola.id;
  const event = await prisma.uitleenEvent.create({ data: { name: EVENT, createdById: 'test-user-logistiek' } });
  ids.event = event.id;
  const order = await prisma.collectEnGoOrder.create({
    data: {
      reservationNumber: NUMBER,
      source: 'PASTE',
      customerName: 'VTK Leuven',
      pickupPoint: 'Colruyt Heverlee',
      pickupFrom: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      rawText: `E2E reservatienummer ${NUMBER}`,
      eventId: event.id,
      lines: {
        create: [
          { sortIndex: 0, category: 'Dranken', productName: COLA_LINE, quantity: 4, note: 'Acti - livecantus' },
          { sortIndex: 1, category: 'Snacks', productName: NUTS_LINE, quantity: 3 },
        ],
      },
    },
  });
  ids.order = order.id;
});

test.afterAll(async () => {
  if (process.env.E2E_KEEP === '1') return;
  const prisma = db();
  // Het nieuwe product heet "Nootjes" met merk E2E: de algemene opruiming ziet het niet.
  const codes = await prisma.uitleenFlesserkeBarcode.findMany({
    where: { code: { in: [COLA_CODE, NUTS_CODE] } },
    select: { itemId: true },
  });
  const created = codes.map((code) => code.itemId).filter((id) => id !== ids.cola);
  await prisma.collectEnGoOrder.deleteMany({ where: { id: ids.order } });
  await prisma.uitleenFlesserkeBarcode.deleteMany({ where: { code: { in: [COLA_CODE, NUTS_CODE] } } });
  await prisma.uitleenFlesserkeBatch.deleteMany({ where: { note: { endsWith: `C&G ${NUMBER}` } } });
  await prisma.collectEnGoProductMatch.deleteMany({ where: { productName: { in: [COLA_LINE, NUTS_LINE] } } });
  await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: { in: created } } });
  await prisma.uitleenEvent.deleteMany({ where: { id: ids.event } });
});

/** Wacht tot React het scanveld overnam; een scan ervoor gaat verloren. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[inputmode="numeric"]');
    return input !== null && Object.keys(input).some((key) => key.startsWith('__reactProps'));
  });
}

/** Een USB-scanner: de cijfers zonder pauze en een Enter, waar de focus ook staat. */
async function scan(page: Page, code: string) {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
}

async function shots(page: Page, name: string, anchor: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.getByRole('heading', { name: anchor }).first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: shot(`${name}-${width}-${scheme}`), fullPage: true });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });
}

test('Alice scant het overschot van een Collect&Go-bestelling in het flesserke', async ({ page }) => {
  const prisma = db();
  await loginAs(page, 'logistiek');

  // De bestelling: enkel lezen, met haar producten en de notitie van de besteller.
  await gotoReady(page, `/beheer/collectengo/${ids.order}`);
  await expect(page.getByRole('heading', { name: `Bestelling ${NUMBER}` })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Acti - livecantus' })).toBeVisible();
  await expect(page.getByRole('button', { name: /importeren/i })).toHaveCount(0);
  await shots(page, 'm31-bestelling', `Bestelling ${NUMBER}`);

  await page.getByRole('link', { name: 'Overschot scannen' }).click();
  await page.waitForURL(`**/beheer/flesserke/scannen?bestelling=${ids.order}`);
  await hydrated(page);
  await expect(page.getByRole('combobox', { name: 'Overschot van een Collect&Go-bestelling' })).toHaveValue(ids.order);

  // 1. Een onbekende code, in het scanveld: de producten van de bestelling staan klaar.
  const scanField = page.getByRole('textbox', { name: 'Streepjescode' });
  await expect(scanField).toBeFocused();
  await scan(page, COLA_CODE);
  await expect(page.getByRole('heading', { name: 'Onbekende code' })).toBeVisible();
  const colaTile = page.getByRole('button', { name: new RegExp(COLA_LINE) });
  await expect(colaTile).toContainText(`Wordt ${FLESSERKE.cola}`);
  await expect(page.getByRole('button', { name: new RegExp(NUTS_LINE) })).toContainText('nieuw product');
  await shots(page, 'm31-scanner-onbekend', 'Onbekende code');

  await colaTile.click();
  await expect(page.getByText(`De code wordt gekoppeld aan ${FLESSERKE.cola}`)).toBeVisible();
  const expiry = page.getByRole('textbox', { name: 'Vervaldatum' });
  await expect(expiry).toBeFocused();

  // Hetzelfde blik nog eens, terwijl de focus in het datumveld staat: +1, en het veld blijft leeg.
  await scan(page, COLA_CODE);
  const quantity = page.getByRole('textbox', { name: 'Aantal' });
  await expect(quantity).toHaveValue('2');
  await expect(expiry).toHaveValue('');

  // De datum als zes cijfers, zoals een mens ze tikt, en Enter.
  await expiry.pressSequentially(EXPIRY.typed, { delay: 90 });
  await expect(expiry).toHaveValue(`${EXPIRY.typed.slice(0, 2)}/${EXPIRY.typed.slice(2, 4)}/${EXPIRY.typed.slice(4)}`);
  await expect(page.locator('#scan-expiry-hint')).toContainText('Vervalt op');
  await expiry.press('Enter');
  await expect(page.getByText(new RegExp(`^2 × ${FLESSERKE.cola}.* toegevoegd`))).toBeVisible();
  const session = page.getByRole('region', { name: /Toegevoegd in deze sessie/ });
  await expect(session.getByRole('heading')).toHaveText('Toegevoegd in deze sessie (1)');
  await expect(session).toContainText(`vervalt ${EXPIRY.shown}`);
  await expect(scanField).toBeFocused();

  const colaCode = await prisma.uitleenFlesserkeBarcode.findUniqueOrThrow({ where: { code: COLA_CODE } });
  expect(colaCode.itemId).toBe(ids.cola);
  const batch = await prisma.uitleenFlesserkeBatch.findFirstOrThrow({
    where: { itemId: ids.cola, note: `Overschot ${EVENT}, C&G ${NUMBER}` },
  });
  expect(batch.quantity).toBe(2);
  expect(batch.expiryDate?.toISOString().slice(0, 10)).toBe(EXPIRY.iso);
  const colaLine = await prisma.collectEnGoOrderLine.findFirstOrThrow({ where: { orderId: ids.order, productName: COLA_LINE } });
  expect(colaLine.flesserkeItemId).toBe(ids.cola);
  expect(await prisma.collectEnGoProductMatch.findFirst({ where: { productName: COLA_LINE } })).toMatchObject({
    flesserkeItemId: ids.cola,
  });

  // 2. Een product dat nog niet bestaat: de naam uit de mail staat al ingevuld.
  await scan(page, NUTS_CODE);
  await expect(page.getByRole('heading', { name: 'Onbekende code' })).toBeVisible();
  await expect(colaTile).toContainText('Heeft al een code');
  await page.getByRole('button', { name: new RegExp(NUTS_LINE) }).click();
  await expect(page.getByRole('textbox', { name: 'Naam van het product' })).toHaveValue(`Nootjes ${RUN}`);
  await expect(page.getByRole('textbox', { name: 'Merk (optioneel)' })).toHaveValue('E2E');
  await page.getByRole('button', { name: 'Eén meer' }).click();
  await page.getByRole('button', { name: 'Eén meer' }).click();
  await expect(quantity).toHaveValue('3');
  await page.getByRole('button', { name: 'Vervalt niet' }).click();
  await expect(page.getByRole('button', { name: 'Vervalt niet' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Toevoegen aan voorraad' }).click();
  await expect(session.getByRole('heading')).toHaveText('Toegevoegd in deze sessie (2)');

  const nuts = await prisma.uitleenFlesserkeBarcode.findUniqueOrThrow({ where: { code: NUTS_CODE }, include: { item: true } });
  expect(nuts.item).toMatchObject({ name: `Nootjes ${RUN}`, brand: 'E2E', contentAmount: '200', contentUnit: 'g', quantity: 3 });

  // 3. Een gekende code: meteen het aantal en de datum, met "Zelfde als vorige".
  await scan(page, COLA_CODE);
  await expect(page.getByRole('heading', { name: FLESSERKE.cola })).toBeVisible();
  await expect(expiry).toBeFocused();
  const same = page.getByRole('button', { name: `Zelfde als vorige (${EXPIRY.shown})` });
  await expect(same).toBeVisible();
  await shots(page, 'm31-scanner-gekend', FLESSERKE.cola);
  await same.click();
  await expect(expiry).toHaveValue(EXPIRY.shown);
  await expiry.press('Enter');
  await expect(session.getByRole('heading')).toHaveText('Toegevoegd in deze sessie (3)');
  expect(
    await prisma.uitleenFlesserkeBatch.count({ where: { itemId: ids.cola, note: `Overschot ${EVENT}, C&G ${NUMBER}` } })
  ).toBe(2);

  // Terug op de bestelling: beide producten hebben nu een code.
  await gotoReady(page, `/beheer/collectengo/${ids.order}`);
  await expect(page.getByText('2 van 2 met een gekende streepjescode')).toBeVisible();

  // Het evenement in het beheer: de bestelling staat erbij, zonder status.
  await gotoReady(page, '/beheer/evenementen');
  // Elk evenement staat dichtgeklapt: eerst de rij openen.
  await page.locator('summary').filter({ hasText: EVENT }).click();
  await page.getByRole('link', { name: `Bestelling ${NUMBER}` }).click();
  await page.waitForURL(`**/beheer/collectengo/${ids.order}`);

  // De lijst: geen importstatus meer, wel het evenement en de rij-acties.
  await gotoReady(page, '/beheer/collectengo');
  const row = page.getByRole('row').filter({ hasText: NUMBER });
  await expect(row).toContainText(EVENT);
  await expect(row.getByRole('link', { name: `Overschot scannen: bestelling ${NUMBER}` })).toBeVisible();
  await expect(row.getByRole('button', { name: `Verwijderen: bestelling ${NUMBER}` })).toBeVisible();
  await expect(page.getByText(/te importeren|geïmporteerd/i)).toHaveCount(0);
  await shots(page, 'm31-lijst', 'Collect&Go');
});
