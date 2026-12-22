import { expect, test } from '@playwright/test';
import { createMemberRequest, db, FLESSERKE, ITEMS } from './support/data';
import { gotoReady, isoDay, loginAs, shot } from './support/session';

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
const GEMENGD = `E2E Logikot gemengd ${RUN}`;
const TENT = { id: `e2e-logikot-tent-${RUN}`, rentMagicId: `E2EL${RUN}`, name: `E2E Logikot tent ${RUN}` };
let loodsId = '';
let gemengdId = '';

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

  // Een aanvraag met de drie soorten lijnen, voor het printblad: van elke soort
  // één lijn Klaar en één Mee (en dus ook Klaar); bij de loods en het depot
  // ook één met nog niets.
  await db().provincieItem.create({
    data: {
      id: TENT.id,
      rentMagicId: TENT.rentMagicId,
      name: TENT.name,
      warehouses: ['Leuven'],
      periodPrices: [],
      itemUrl: 'https://example.invalid/e2e-logikot-tent',
      lastSeenAt: new Date(),
    },
  });
  gemengdId = await createMemberRequest({
    eventName: GEMENGD,
    pickupInDays: 1,
    returnInDays: 2,
    status: 'APPROVED',
    lines: [
      { item: ITEMS.statafel, quantity: 2 },
      { item: ITEMS.kabel, quantity: 1 },
      { item: ITEMS.tap, quantity: 1 },
    ],
    flesserke: [
      { item: FLESSERKE.cola, quantity: 6 },
      { item: FLESSERKE.chips, quantity: 6 },
    ],
  });
  const klaar = { preparedAt: new Date(), preparedById: 'test-user-logistiek' };
  const mee = { ...klaar, takenAt: new Date(), takenById: 'test-user-logistiek' };
  for (const [name, data] of [[ITEMS.statafel, klaar], [ITEMS.kabel, mee]] as const) {
    await db().uitleenReservationLine.updateMany({ where: { reservationId: gemengdId, itemName: name }, data });
  }
  for (const [name, data] of [[FLESSERKE.cola, klaar], [FLESSERKE.chips, mee]] as const) {
    await db().uitleenFlesserkeLine.updateMany({ where: { reservationId: gemengdId, itemName: name }, data });
  }
  await db().uitleenDepotLine.createMany({
    data: [
      { quantity: 1, warehouse: 'Leuven', ...klaar },
      { quantity: 2, warehouse: 'Leuven', ...mee },
      { quantity: 3, warehouse: 'Leuven' },
    ].map((line) => ({
      ...line,
      reservationId: gemengdId,
      provincieItemId: TENT.id,
      itemName: `${TENT.name} ${line.quantity}`,
      rentMagicId: TENT.rentMagicId,
      lineStatus: 'APPROVED' as const,
    })),
  });
});

test.afterAll(async () => {
  if (process.env.E2E_KEEP === '1') return;
  await db().uitleenReservation.deleteMany({ where: { eventName: { in: [LOODS, DRANK, GEMENGD] } } });
  await db().uitleenEvent.deleteMany({ where: { name: EVENT } });
  await db().provincieItem.deleteMany({ where: { id: TENT.id } });
});

test('de week toont de aanvraag onder vandaag en onder haar evenement', async ({ page }) => {
  await loginAs(page, 'logistiek');
  await gotoReady(page, '/beheer/logikot');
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
    await gotoReady(page, `/beheer/logikot/${loodsId}`);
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

test('het printblad vinkt Klaar en Mee aan voor de loods, het depot en het flesserke', async ({ page }) => {
  await loginAs(page, 'logistiek');
  await gotoReady(page, `/beheer/aanvragen/${gemengdId}/print`);
  const sheet = page.locator('article.print-sheet');
  const section = (title: string) => sheet.locator('section.sheet-section').filter({ has: page.getByRole('heading', { name: title }) });
  // Per sectie: hoeveel regels, en hoeveel vakjes Klaar en Mee al aangevinkt staan.
  for (const [title, rows] of [
    ['Materiaal uit de loods', 3],
    ['Depot van de provincie', 3],
    ['Flesserke', 2],
  ] as const) {
    await expect(section(title).locator('tbody tr')).toHaveCount(rows);
    await expect(section(title).getByText('klaargezet', { exact: true })).toHaveCount(2);
    await expect(section(title).getByText('meegegeven', { exact: true })).toHaveCount(1);
  }
  await page.screenshot({ path: shot('logikot-printblad'), fullPage: true });
});

test('het blad per evenement vinkt ook het depot en het flesserke aan', async ({ page }) => {
  const event = await db().uitleenEvent.findFirstOrThrow({ where: { name: EVENT }, select: { id: true } });
  await db().uitleenReservation.update({ where: { id: gemengdId }, data: { eventId: event.id } });
  await loginAs(page, 'logistiek');
  await gotoReady(page, `/beheer/evenementen/${event.id}/print`);
  const sheet = page.locator('article.print-sheet');
  const section = (title: string) => sheet.locator('section.sheet-section').filter({ has: page.getByRole('heading', { name: title }) });
  // Het depot staat nu ook op dit blad; het flesserke telt de cola van de
  // andere aanvraag mee, zonder vinkjes.
  for (const [title, rows] of [
    ['Depot van de provincie', 3],
    ['Flesserke', 3],
  ] as const) {
    await expect(section(title).locator('tbody tr')).toHaveCount(rows);
    await expect(section(title).getByText('klaargezet', { exact: true })).toHaveCount(2);
    await expect(section(title).getByText('meegegeven', { exact: true })).toHaveCount(1);
  }
  await page.screenshot({ path: shot('logikot-printblad-evenement'), fullPage: true });
});

test('de weekafdruk begint elk blad op een nieuwe pagina, in elke browser', async ({ page }) => {
  await loginAs(page, 'logistiek');
  await gotoReady(page, '/beheer/logikot/print');
  await page.emulateMedia({ media: 'print' });
  const sheets = page.locator('article.print-sheet');
  expect(await sheets.count()).toBeGreaterThan(1);
  // Safari telt een geforceerd pagina-einde enkel tussen gewone blokken: één grid
  // of flexbox rond de bladen, en het volgende evenement begint halverwege een
  // pagina. Chrome vergeeft dat, dus een PDF uit Chrome bewijst hier niets.
  const layout = await sheets.evaluateAll((all) => {
    const around = new Set<string>();
    for (let node = all[0].parentElement; node; node = node.parentElement) around.add(getComputedStyle(node).display);
    return { around: [...around], breaks: all.slice(1).map((sheet) => getComputedStyle(sheet).breakBefore) };
  });
  expect(layout.around).toEqual(['block']);
  expect(new Set(layout.breaks)).toEqual(new Set(['page']));
});
