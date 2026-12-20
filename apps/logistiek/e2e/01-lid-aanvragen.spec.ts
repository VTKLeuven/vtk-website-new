import { expect, test, type Page } from '@playwright/test';
import { db, FLESSERKE, ITEMS } from './support/data';
import { isoDay, loginAs, shot } from './support/session';

/**
 * Een postlid (Carol, post Sport) vraagt alles aan voor één evenement, zoals de
 * How to logi het beschrijft: materiaal, flesserke en een rit, twee weken of
 * meer op voorhand. Daarna ziet ze het onder "Mijn aanvragen" en annuleert ze
 * een aanvraag die ze per ongeluk twee keer indiende.
 *
 * De velden worden op hun toegankelijke naam gezocht (`getByLabel`,
 * `getByRole`): vindt de test een veld niet op zijn naam, dan vindt een
 * screenreader het ook niet, en is het label dus niet eenduidig.
 */

const RUN = Date.now().toString(36).slice(-5);
export const EVENT = `E2E Galabal ${RUN}`;

test.describe.configure({ mode: 'serial' });

async function setStepper(page: Page, itemName: string, value: number) {
  const field = page.getByRole('spinbutton', { name: `Aantal: ${itemName}` });
  await field.fill(String(value));
  await field.blur();
  await expect(field).toHaveValue(String(value));
}

test('een postlid vraagt materiaal aan voor een nieuw evenement', async ({ page }) => {
  await loginAs(page, 'post');
  await page.goto('/materiaal');
  await expect(page.getByRole('heading', { level: 1, name: 'Bestel materiaal' })).toBeVisible();

  await page.getByLabel('Evenement / activiteit', { exact: true }).fill(EVENT);
  await page.getByLabel('Locatie (optioneel)', { exact: true }).fill('Waaiberg');
  await page.getByLabel('Verwachte opkomst (optioneel)', { exact: true }).fill('300');
  await page.getByLabel('Contactpersoon (optioneel)', { exact: true }).fill('Nonkel Roger');
  await page.getByLabel('Telefoon contactpersoon (optioneel)', { exact: true }).fill('+32 470 00 00 00');
  await page.getByRole('checkbox', { name: /Maak hier een nieuw evenement van/ }).check();

  await page.getByRole('button', { name: /E2E Feestmateriaal/ }).click();
  await setStepper(page, ITEMS.statafel, 10);
  await setStepper(page, ITEMS.tap, 1);
  await setStepper(page, ITEMS.kabel, 4);

  const aside = page.getByRole('complementary');
  await aside.locator('input[type=date]').nth(0).fill(isoDay(21));
  await page.getByRole('combobox', { name: 'Dagdeel afhalen' }).selectOption({ label: 'namiddag' });
  await aside.locator('input[type=date]').nth(1).fill(isoDay(22));
  await page.getByRole('combobox', { name: 'Dagdeel terugbrengen' }).selectOption({ label: 'voormiddag' });
  await page.getByLabel('Extra info (optioneel)', { exact: true }).last().fill('Statafels graag met hoes.');
  await page.screenshot({ path: shot('lid-materiaal-ingevuld'), fullPage: true });

  await page.getByRole('button', { name: 'Aanvraag indienen' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/materiaal'), { timeout: 60_000 });

  const reservation = await db().uitleenReservation.findFirstOrThrow({
    where: { eventName: EVENT, userId: 'test-user-post' },
    include: { lines: true },
  });
  expect(reservation.status).toBe('REQUESTED');
  expect(reservation.eventId, 'het vinkje maakt een evenement aan').not.toBeNull();
  expect(reservation.lines.map((line) => [line.itemName, line.quantity]).sort()).toEqual(
    [
      [ITEMS.kabel, 4],
      [ITEMS.statafel, 10],
      [ITEMS.tap, 1],
    ].sort()
  );
});

test('een postlid vraagt flesserke aan onder hetzelfde evenement', async ({ page }) => {
  await loginAs(page, 'post');
  await page.goto('/flesserke');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.getByLabel('Evenement / activiteit', { exact: true }).fill(EVENT);
  // Het evenement van de vorige aanvraag staat bovenaan, bij "Van jouw post".
  await page.getByRole('searchbox', { name: 'Zoek een evenement' }).fill(EVENT);
  await page.getByRole('button', { name: new RegExp(EVENT) }).click();

  await setStepper(page, FLESSERKE.cola, 12);
  await setStepper(page, FLESSERKE.chips, 8);
  const aside = page.getByRole('complementary');
  await aside.locator('input[type=date]').nth(0).fill(isoDay(21));
  await page.getByRole('combobox', { name: 'Dagdeel' }).selectOption({ label: 'namiddag' });
  await page.screenshot({ path: shot('lid-flesserke-ingevuld'), fullPage: true });
  await page.getByRole('button', { name: 'Aanvraag indienen' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/flesserke'), { timeout: 60_000 });

  const reservation = await db().uitleenReservation.findFirstOrThrow({
    where: { userId: 'test-user-post', flesserkeLines: { some: {} }, eventName: EVENT },
    include: { flesserkeLines: true, event: true },
  });
  expect(reservation.event?.name).toBe(EVENT);
  expect(reservation.flesserkeLines.reduce((sum, line) => sum + line.quantity, 0)).toBe(20);
});

test('een postlid vraagt een rit met de kar aan, heen en terug', async ({ page }) => {
  await loginAs(page, 'post');
  await page.goto('/vervoer');
  await page.getByRole('searchbox', { name: 'Zoek een evenement' }).fill(EVENT);
  await page.getByRole('button', { name: new RegExp(EVENT) }).click();

  const vehicles = page.getByRole('group', { name: 'Voertuig' });
  await expect(vehicles.getByRole('checkbox', { name: 'Kar', exact: true })).toBeChecked();

  await page.locator('input[type=date]').first().fill(isoDay(21));
  await page.getByRole('combobox', { name: 'Startuur' }).selectOption('14:00');
  await page.locator('input[type=date]').nth(1).fill(isoDay(21));
  await page.getByRole('combobox', { name: 'Einduur' }).selectOption('16:00');
  await page.getByLabel('Waarvoor dient de rit?', { exact: true }).fill('Materiaal en flesserke naar de Waaiberg');
  await page.getByLabel('Laadadres (optioneel)', { exact: true }).fill('Loods, Kasteelpark Arenberg');
  await page.getByLabel('Bestemming (optioneel)', { exact: true }).fill('Waaiberg, Tiensestraat 115');
  await page.getByLabel('Bijrijder 1: naam', { exact: true }).fill('Jan Bijrijder');
  await page.getByLabel('Bijrijder 1: telefoon', { exact: true }).fill('+32 470 11 22 33');
  await page.screenshot({ path: shot('lid-vervoer-ingevuld'), fullPage: true });
  await page.getByRole('button', { name: 'Rit aanvragen' }).click();
  await page.waitForURL((url) => !url.pathname.match(/^\/vervoer\/?$/), { timeout: 60_000 });

  const booking = await db().uitleenTransportBooking.findFirstOrThrow({
    where: { userId: 'test-user-post', event: { name: EVENT } },
  });
  expect(booking.status).toBe('REQUESTED');
});

test('het postlid ziet alles onder Mijn aanvragen en annuleert een dubbele aanvraag', async ({ page }) => {
  // Een tweede, identieke materiaalaanvraag: het klassieke dubbel indienen.
  const original = await db().uitleenReservation.findFirstOrThrow({
    where: { eventName: EVENT, userId: 'test-user-post', lines: { some: {} } },
    include: { lines: true },
  });
  const duplicate = await db().uitleenReservation.create({
    data: {
      userId: original.userId,
      requesterType: original.requesterType,
      groupId: original.groupId,
      eventName: original.eventName,
      eventId: original.eventId,
      pickupDate: original.pickupDate,
      returnDate: original.returnDate,
      totalPriceCents: original.totalPriceCents,
      totalDepositCents: original.totalDepositCents,
      lines: {
        create: original.lines.map((line) => ({
          itemId: line.itemId,
          itemName: line.itemName,
          quantity: line.quantity,
          unitPriceCents: line.unitPriceCents,
          unitDepositCents: line.unitDepositCents,
        })),
      },
    },
  });

  await loginAs(page, 'post');
  await page.goto('/reservaties');
  await expect(page.getByRole('heading', { level: 1, name: 'Mijn aanvragen' })).toBeVisible();
  await expect(page.getByText(EVENT).first()).toBeVisible();
  await page.screenshot({ path: shot('lid-mijn-aanvragen'), fullPage: true });

  await page.goto(`/reservaties/${duplicate.id}`);
  // Dezelfde naam als in de lijst: een "aanvraag" (U8).
  await page.getByRole('button', { name: 'Aanvraag annuleren' }).click();
  // Een bevestiging, geen kale knop (CLAUDE.md).
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: shot('lid-annuleren-bevestiging') });
  await dialog.getByRole('button', { name: 'Ja, annuleren' }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id: duplicate.id } })).status)
    .toBe('CANCELLED');
});

test('een student zonder post krijgt uitleg in plaats van een formulier', async ({ page }) => {
  await loginAs(page, 'student');
  // Hetzelfde paneel op alle drie (U9); flesserke is altijd enkel intern en
  // zegt dat met een eigen reden in plaats van "nog niet open".
  const expected: Record<string, string> = {
    '/materiaal': 'Nog niet open voor externen',
    '/vervoer': 'Nog niet open voor externen',
    '/flesserke': 'Flesserke is voor de eigen werking van VTK',
  };
  for (const [path, text] of Object.entries(expected)) {
    await page.goto(path);
    await expect(page.getByText(text).first(), path).toBeVisible();
    await expect(page.getByRole('button', { name: /Aanvraag indienen|Rit aanvragen/ }), path).toHaveCount(0);
  }
  await page.screenshot({ path: shot('extern-niet-open'), fullPage: true });
});
