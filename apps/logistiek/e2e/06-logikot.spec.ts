import { expect, test } from '@playwright/test';
import { createMemberRequest, db, FLESSERKE, ITEMS } from './support/data';
import { isoDay, loginAs, shot } from './support/session';

/**
 * Logikot (M28): de week toont een goedgekeurde aanvraag onder de juiste dag en
 * het juiste evenement, en op een telefoon tikt Logistiek lijnen op Mee aan die
 * na herladen blijven staan.
 *
 * Twee aanvragen op één evenement, met afhaling vandaag: één met materiaal uit
 * de loods, één met flesserke. Alles draagt `E2E ` in de naam; de globale
 * opruiming neemt het mee.
 */

const RUN = Date.now().toString(36).slice(-5);
const EVENT = `E2E Logikot ${RUN}`;
const LOODS = `E2E Logikot loods ${RUN}`;
const DRANK = `E2E Logikot drank ${RUN}`;
let loodsId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const event = await db().uitleenEvent.create({
    data: { name: EVENT, location: 'E2E zaal', startAt: new Date(Date.now() + 6 * 3600_000), createdById: 'test-user-logistiek' },
  });
  loodsId = await createMemberRequest({
    eventName: LOODS,
    pickupInDays: 0,
    returnInDays: 2,
    status: 'APPROVED',
    lines: [
      { item: ITEMS.statafel, quantity: 6 },
      { item: ITEMS.kabel, quantity: 2 },
      { item: ITEMS.tap, quantity: 1 },
    ],
  });
  const drank = await createMemberRequest({
    eventName: DRANK,
    pickupInDays: 0,
    returnInDays: 2,
    status: 'APPROVED',
    flesserke: [{ item: FLESSERKE.cola, quantity: 12 }],
  });
  await db().uitleenReservation.updateMany({ where: { id: { in: [loodsId, drank] } }, data: { eventId: event.id } });
});

test.afterAll(async () => {
  if (process.env.E2E_KEEP === '1') return;
  await db().uitleenReservation.deleteMany({ where: { eventName: { in: [LOODS, DRANK] } } });
  await db().uitleenEvent.deleteMany({ where: { name: EVENT } });
});

test('de week toont de aanvraag onder vandaag en onder haar evenement', async ({ page }) => {
  await loginAs(page, 'logistiek');
  await page.goto('/beheer/logikot');
  const today = page.getByRole('region', { name: /Vandaag/ });
  await expect(today).toBeVisible();
  expect(await today.getAttribute('aria-labelledby')).toBe(`dag-${isoDay(0)}`);

  const event = today.getByRole('listitem').filter({ has: page.getByRole('heading', { name: EVENT }) });
  await expect(event).toHaveCount(1);
  await expect(event.getByText('2 aanvragen')).toBeVisible();
  await expect(event.getByText(ITEMS.statafel)).toBeVisible();
  await expect(event.getByText(FLESSERKE.cola)).toBeVisible();
  await expect(event.getByRole('link', { name: `Openen: alle aanvragen van ${EVENT} samen` })).toBeVisible();
  await expect(event.getByRole('link', { name: `Afdrukken: ${LOODS}, Sport` })).toHaveAttribute(
    'href',
    `/beheer/aanvragen/${loodsId}/print`
  );
  await page.screenshot({ path: shot('logikot-week'), fullPage: true });
});

test.describe('op een telefoon', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

  test('Mee aantikken blijft staan na herladen', async ({ page }) => {
    await loginAs(page, 'logistiek');
    await page.goto(`/beheer/logikot/${loodsId}`);
    // Pas tikken als de lijst gehydrateerd is: een tik daarvoor doet niets.
    await expect(page.locator('[data-ready]')).toHaveCount(1);

    await page.locator('label', { hasText: 'Meegeven' }).tap();
    await expect(page.getByRole('radio', { name: /Meegeven/ })).toBeChecked();

    for (const item of [ITEMS.statafel, ITEMS.kabel]) {
      const row = page.getByRole('button', { name: new RegExp(`× ${item}: Mee$`) });
      const saved = page.waitForResponse((response) => response.request().method() === 'POST');
      await row.tap();
      await expect(row).toHaveAttribute('aria-pressed', 'true');
      await saved;
    }
    await expect(page.locator('label', { hasText: 'Meegeven' })).toContainText('2/3');

    await page.reload();
    await expect(page.locator('[data-ready]')).toHaveCount(1);
    // De keuze staat in het adres en blijft dus Meegeven.
    await expect(page.getByRole('radio', { name: /Meegeven/ })).toBeChecked();
    await expect(page.getByRole('button', { name: new RegExp(`× ${ITEMS.statafel}: Mee$`) })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: new RegExp(`× ${ITEMS.kabel}: Mee$`) })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: new RegExp(`× ${ITEMS.tap}: Mee$`) })).toHaveAttribute('aria-pressed', 'false');
    // Wat mee is, staat ook klaar.
    await expect(page.locator('label', { hasText: 'Klaarzetten' })).toContainText('2/3');
    await page.screenshot({ path: shot('logikot-telefoon'), fullPage: true });

    const lines = await db().uitleenReservationLine.findMany({
      where: { reservationId: loodsId },
      select: { itemName: true, takenAt: true, takenById: true },
    });
    const taken = lines.filter((line) => line.takenAt).map((line) => line.itemName).sort();
    expect(taken).toEqual([ITEMS.kabel, ITEMS.statafel].sort());
    expect(lines.every((line) => !line.takenAt || line.takenById === 'test-user-logistiek')).toBe(true);
  });
});
