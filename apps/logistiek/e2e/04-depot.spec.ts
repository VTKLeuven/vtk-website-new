import { expect, test } from '@playwright/test';
import { db } from './support/data';
import { isoDay, loginAs, shot } from './support/session';

/**
 * Het depot van de provincie (D14): een postlid vraagt een artikel aan vanaf
 * het tabblad van een item of rechtstreeks op /depot, kort dag; Logistiek kiest
 * de balie, keurt goed en zet "Besteld bij de provincie".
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

test('een postlid vraagt een artikel uit het depot aan, zonder prijzen', async ({ page }) => {
  await loginAs(page, 'post');
  await page.goto(`/depot?artikel=${TENT.rentMagicId}`);
  await expect(page.getByRole('heading', { level: 1, name: /Depot/ })).toBeVisible();
  // Het artikel uit de link staat al in de aanvraag.
  await expect(page.getByRole('spinbutton', { name: `Aantal: ${TENT.name}` })).toHaveValue('1');
  await expect(page.getByText('99,99')).toHaveCount(0);

  await page.getByLabel('Evenement / activiteit', { exact: true }).fill(EVENT);
  await page.getByLabel('Locatie (optioneel)', { exact: true }).fill('Waaiberg');
  await page.getByRole('checkbox', { name: /Maak hier een nieuw evenement van/ }).check();
  await page.getByRole('spinbutton', { name: `Aantal: ${TENT.name}` }).fill('2');

  const aside = page.getByRole('complementary');
  await aside.locator('input[type=date]').nth(0).fill(isoDay(10));
  await aside.locator('input[type=date]').nth(1).fill(isoDay(12));
  // Tien dagen is minder dan drie weken: een waarschuwing, geen blokkade.
  await expect(aside.getByRole('status')).toContainText('kort dag');
  await page.screenshot({ path: shot('depot-lid-ingevuld'), fullPage: true });

  await page.getByRole('button', { name: 'Depotaanvraag indienen' }).click();
  await page.waitForURL((url) => url.pathname.startsWith('/reservaties'), { timeout: 60_000 });

  const reservation = await db().uitleenReservation.findFirstOrThrow({
    where: { eventName: EVENT, userId: 'test-user-post' },
    include: { depotLines: true, lines: true },
  });
  expect(reservation.lines).toHaveLength(0);
  expect(reservation.depotLines.map((line) => [line.itemName, line.quantity])).toEqual([[TENT.name, 2]]);

  await expect(page.getByRole('heading', { name: 'Depot (provincie)' })).toBeVisible();
  await page.getByRole('link', { name: new RegExp(EVENT) }).first().click();
  await expect(page.getByRole('heading', { name: 'Uit het depot (provincie)' })).toBeVisible();
  await expect(page.getByRole('listitem').getByText('Aangevraagd', { exact: true })).toBeVisible();
});

test('Logistiek kiest de balie, keurt goed en zet besteld', async ({ page }) => {
  const reservation = await db().uitleenReservation.findFirstOrThrow({ where: { eventName: EVENT } });
  await loginAs(page, 'logistiek');
  await page.goto('/beheer/aanvragen');
  await expect(page.getByText('Depot provincie').first()).toBeVisible();

  await page.goto(`/beheer/aanvragen/${reservation.id}`);
  await expect(page.getByRole('heading', { name: /Uit het depot \(provincie\)/ })).toContainText('Kort dag');
  await page.getByRole('combobox', { name: 'Balie' }).selectOption('Asse');
  await expect
    .poll(async () => (await db().uitleenDepotLine.findFirstOrThrow({ where: { reservationId: reservation.id } })).warehouse)
    .toBe('Asse');

  await page.getByRole('button', { name: 'Goedkeuren', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status)
    .toBe('APPROVED');

  await page.goto('/beheer/aanvragen');
  const toOrder = page.getByRole('region', { name: /Te bestellen bij de provincie/ });
  await expect(toOrder).toContainText('Balie Asse');
  await expect(toOrder).toContainText(TENT.name);
  await page.screenshot({ path: shot('depot-team-te-bestellen'), fullPage: true });

  await page.goto(`/beheer/aanvragen/${reservation.id}`);
  await page.getByRole('button', { name: 'Besteld bij de provincie' }).click();
  await expect
    .poll(async () => (await db().uitleenDepotLine.findFirstOrThrow({ where: { reservationId: reservation.id } })).orderedAt)
    .not.toBeNull();
  await expect(page.getByText(/Besteld op/)).toBeVisible();
  await page.screenshot({ path: shot('depot-team-besteld'), fullPage: true });
});
