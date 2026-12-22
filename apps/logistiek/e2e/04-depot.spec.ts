import { expect, type Page, test } from '@playwright/test';
import { db, ITEMS } from './support/data';
import { gotoReady, isoDay, loginAs, shot } from './support/session';

/**
 * Het depot van de provincie in /materiaal (D14, D15): een postlid kiest boven
 * de zoekbalk tussen Loods en Depot, zet een artikel van de provincie en een
 * item uit de loods in één aanvraag en dient ze in; Logistiek kiest de balie,
 * keurt goed en zet "Besteld bij de provincie"; het lid ziet daarna dat die lijn
 * vastligt.
 *
 * De artikels zijn eigen rijen (`E2E ...`), geen echte catalogus: de test praat
 * nooit met de site van de provincie, en de knop "Is het vrij?" wordt niet
 * aangeraakt.
 */

const RUN = Date.now().toString(36).slice(-5);
const EVENT = `E2E Depot ${RUN}`;
const TENT = { id: `e2e-depot-tent-${RUN}`, rentMagicId: `E2E${RUN}1`, name: `E2E Partytent ${RUN}` };

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const now = new Date();
  await db().provincieItem.create({
    data: {
      id: TENT.id,
      rentMagicId: TENT.rentMagicId,
      name: TENT.name,
      brand: 'E2E Tenten',
      categoryName: 'E2E Tenten',
      warehouses: ['Leuven', 'Asse'],
      periodPrices: [{ label: 'Weekend', price: 'EUR 99,99' }],
      maxPerCustomer: 2,
      itemUrl: 'https://example.invalid/e2e-tent',
      lastSeenAt: now,
    },
  });
});

test.afterAll(async () => {
  if (process.env.E2E_KEEP === '1') return;
  // De lijnen houden het artikel vast: eerst de aanvraag (de lijnen gaan mee).
  await db().uitleenReservation.deleteMany({ where: { eventName: EVENT } });
  await db().uitleenEvent.deleteMany({ where: { name: EVENT } });
  await db().provincieItem.deleteMany({ where: { id: TENT.id } });
});

function sources(page: Page) {
  return page.getByRole('navigation', { name: 'Waar komt het vandaan?' });
}

test('Loods en Depot boven de zoekbalk, in de URL', async ({ page }) => {
  await loginAs(page, 'post');
  await gotoReady(page, '/materiaal?bron=depot');
  await expect(sources(page).getByRole('link', { name: 'Depot' })).toHaveAttribute('aria-current', 'true');
  await expect(sources(page).getByRole('link', { name: 'Loods' })).not.toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('searchbox', { name: /merk of nummer/ })).toBeVisible();

  await sources(page).getByRole('link', { name: 'Loods' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/materiaal' && !url.searchParams.has('bron'));
  await expect(sources(page).getByRole('link', { name: 'Loods' })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('button', { name: /E2E Feestmateriaal/ })).toBeVisible();

  // Terug met de knop van de browser: weer het depot.
  await page.goBack();
  await expect(page).toHaveURL(/bron=depot/);
  await expect(sources(page).getByRole('link', { name: 'Depot' })).toHaveAttribute('aria-current', 'true');
});

test('een externe ziet enkel de loods, zonder keuze', async ({ page }) => {
  await loginAs(page, 'student');
  await gotoReady(page, '/materiaal?bron=depot');
  await expect(sources(page)).toHaveCount(0);
  await expect(page.getByText(TENT.name)).toHaveCount(0);
});

test('een postlid zet een tent uit het depot en statafels uit de loods in één aanvraag', async ({ page }) => {
  await loginAs(page, 'post');
  // De oude link (de knop op het tabblad "Bij de provincie" van vroeger)
  // komt in /materiaal terecht, met het artikel al in de aanvraag.
  await gotoReady(page, `/depot?artikel=${TENT.rentMagicId}`);
  await expect(page).toHaveURL((url) => url.pathname === '/materiaal' && url.searchParams.get('bron') === 'depot');
  const aside = page.getByRole('complementary');
  await expect(aside.getByRole('heading', { name: 'Uit het depot (provincie)' })).toBeVisible();
  await expect(aside).toContainText(`${TENT.name} × 1`);
  await expect(page.getByRole('spinbutton', { name: `Aantal: ${TENT.name}` })).toHaveValue('1');
  // Geen prijzen van de provincie (D14), wel hun maximum.
  await expect(page.getByText('99,99')).toHaveCount(0);
  await expect(page.getByText('2 per aanvraag').first()).toBeVisible();

  await page.getByLabel('Evenement / activiteit', { exact: true }).fill(EVENT);
  await page.getByLabel('Locatie (optioneel)', { exact: true }).fill('Waaiberg');
  await page.getByRole('checkbox', { name: /Maak hier een nieuw evenement van/ }).check();
  await page.getByRole('button', { name: `Meer: ${TENT.name}` }).click();
  await expect(page.getByRole('spinbutton', { name: `Aantal: ${TENT.name}` })).toHaveValue('2');
  // Het maximum van de provincie: de plusknop houdt op.
  await expect(page.getByRole('button', { name: `Meer: ${TENT.name}` })).toBeDisabled();

  // Naar de loods: de tent blijft in "Jouw aanvraag" staan.
  await sources(page).getByRole('link', { name: 'Loods' }).click();
  await expect(page).toHaveURL((url) => !url.searchParams.has('bron') && !url.searchParams.has('artikel'));
  await page.getByRole('button', { name: /E2E Feestmateriaal/ }).click();
  await page.getByRole('spinbutton', { name: `Aantal: ${ITEMS.statafel}` }).fill('3');
  await expect(aside.getByRole('heading', { name: 'Uit de loods' })).toBeVisible();
  await expect(aside).toContainText(`${ITEMS.statafel} × 3`);
  await expect(aside).toContainText(`${TENT.name} × 2`);

  await page.getByLabel('Afhalen op', { exact: true }).fill(isoDay(10));
  await page.getByLabel('Terugbrengen op', { exact: true }).fill(isoDay(12));
  // Tien dagen is minder dan drie weken: een waarschuwing, geen blokkade.
  await expect(aside.getByRole('status').filter({ hasText: 'kort dag' })).toBeVisible();
  await page.screenshot({ path: shot('depot-lid-gemengd'), fullPage: true });

  await page.getByRole('button', { name: 'Aanvraag indienen' }).click();
  await page.waitForURL((url) => url.pathname.startsWith('/reservaties'), { timeout: 60_000 });

  const reservation = await db().uitleenReservation.findFirstOrThrow({
    where: { eventName: EVENT, userId: 'test-user-post' },
    include: { depotLines: true, lines: true },
  });
  expect(reservation.lines.map((line) => [line.itemName, line.quantity])).toEqual([[ITEMS.statafel, 3]]);
  expect(reservation.depotLines.map((line) => [line.itemName, line.quantity])).toEqual([[TENT.name, 2]]);

  // Eén aanvraag, onder Materiaal, met allebei in de inhoud.
  const row = page.getByRole('link', { name: new RegExp(EVENT) }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByRole('heading', { name: 'Uit de loods' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Uit het depot (provincie)' })).toBeVisible();
  await page.screenshot({ path: shot('depot-lid-aanvraag'), fullPage: true });
});

test('Logistiek kiest de balie, keurt goed en zet besteld', async ({ page }) => {
  const reservation = await db().uitleenReservation.findFirstOrThrow({ where: { eventName: EVENT } });
  await loginAs(page, 'logistiek');
  await gotoReady(page, '/beheer/aanvragen');
  await expect(page.getByText('Depot provincie').first()).toBeVisible();

  await gotoReady(page, `/beheer/aanvragen/${reservation.id}`);
  await expect(page.getByRole('heading', { name: /Uit het depot \(provincie\)/ })).toContainText('Kort dag');
  await page.getByRole('combobox', { name: 'Balie' }).selectOption('Asse');
  await expect
    .poll(async () => (await db().uitleenDepotLine.findFirstOrThrow({ where: { reservationId: reservation.id } })).warehouse)
    .toBe('Asse');

  await page.getByRole('button', { name: 'Goedkeuren', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status)
    .toBe('APPROVED');

  await gotoReady(page, '/beheer/aanvragen');
  const toOrder = page.getByRole('region', { name: /Te bestellen bij de provincie/ });
  await expect(toOrder).toContainText('Balie Asse');
  await expect(toOrder).toContainText(TENT.name);
  await page.screenshot({ path: shot('depot-team-te-bestellen'), fullPage: true });

  await gotoReady(page, `/beheer/aanvragen/${reservation.id}`);
  await page.getByRole('button', { name: 'Besteld bij de provincie' }).click();
  await expect
    .poll(async () => (await db().uitleenDepotLine.findFirstOrThrow({ where: { reservationId: reservation.id } })).orderedAt)
    .not.toBeNull();
  await expect(page.getByText(/Besteld op/)).toBeVisible();

  // Het teamformulier toont de tent, maar laat ze staan.
  await page.getByRole('button', { name: 'Aanvraag bewerken' }).click();
  await expect(page.getByText(/Het aantal, de beslissing en de balie pas je aan in het blok/)).toBeVisible();
  await page.screenshot({ path: shot('depot-team-besteld'), fullPage: true });
});

test('het lid bewerkt de aanvraag; de bestelde tent ligt vast', async ({ page }) => {
  const reservation = await db().uitleenReservation.findFirstOrThrow({ where: { eventName: EVENT } });
  await loginAs(page, 'post');
  await gotoReady(page, `/reservaties/${reservation.id}`);
  await page.getByRole('button', { name: 'Aanvraag bewerken' }).click();
  const aside = page.getByRole('complementary').filter({ hasText: 'Jouw aanvraag' });
  await expect(aside).toContainText(/Al besteld bij de provincie/);
  await expect(aside).toContainText(`${TENT.name} × 2`);
  await page.getByRole('button', { name: /E2E Feestmateriaal/ }).click();
  await page.getByRole('spinbutton', { name: `Aantal: ${ITEMS.statafel}` }).fill('4');
  await page.getByRole('button', { name: 'Wijzigingen opslaan' }).click();
  await expect
    .poll(async () => (await db().uitleenReservationLine.findFirstOrThrow({ where: { reservationId: reservation.id } })).quantity)
    .toBe(4);
  const tent = await db().uitleenDepotLine.findFirstOrThrow({ where: { reservationId: reservation.id } });
  expect([tent.quantity, tent.warehouse, tent.orderedAt === null]).toEqual([2, 'Asse', false]);
});
