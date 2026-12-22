import { expect, type Page, test } from '@playwright/test';
import { createMemberRequest, db, FLESSERKE, ITEMS } from './support/data';
import { gotoReady, loginAs, shot } from './support/session';

/**
 * Het Collect&Go-nummer achteraf doorgeven (M29): Carol (post Sport) opent
 * Mijn evenementen › het evenement, tikt het nummer in bij een aanvraag die al
 * afgehaald is, en ziet het na herladen terug, met de bestelmail die al binnen
 * was meteen gekoppeld. Een tweede evenement met twee aanvragen toont het veld
 * per aanvraag.
 *
 * De bestelmail is een eigen rij, zoals de poller ze zou bewaren; de test praat
 * nooit met Collect&Go.
 */

const RUN = Date.now().toString(36).slice(-5);
const SINGLE = `E2E CG achteraf ${RUN}`;
const DOUBLE = `E2E CG twee aanvragen ${RUN}`;
// Elf cijfers die met 9 beginnen: geen echte bestelling in de gedeelde databank.
const NUMBER = `9${String(Date.now()).slice(-10)}`;

const ids: { events: string[]; reservations: string[]; order: string } = { events: [], reservations: [], order: '' };

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const prisma = db();
  const sport = await prisma.group.findFirstOrThrow({ where: { code: 'SPORT' }, select: { id: true } });
  // Het evenement is van de post, niet van Carol: ze komt erbij langs haar post.
  const [single, double] = await Promise.all(
    [SINGLE, DOUBLE].map((name) =>
      prisma.uitleenEvent.create({ data: { name, groupId: sport.id, createdById: 'test-user-logistiek' } })
    )
  );
  ids.events = [single.id, double.id];

  const pickedUp = await createMemberRequest({
    eventName: SINGLE,
    pickupInDays: -3,
    returnInDays: 1,
    lines: [{ item: ITEMS.statafel, quantity: 2 }],
    status: 'APPROVED',
  });
  const material = await createMemberRequest({
    eventName: DOUBLE,
    pickupInDays: -1,
    returnInDays: 2,
    lines: [{ item: ITEMS.kabel, quantity: 1 }],
    status: 'APPROVED',
  });
  const drinks = await createMemberRequest({
    eventName: DOUBLE,
    pickupInDays: 4,
    returnInDays: 4,
    flesserke: [{ item: FLESSERKE.cola, quantity: 6 }],
  });
  ids.reservations = [pickedUp, material, drinks];
  await prisma.uitleenReservation.update({
    where: { id: pickedUp },
    data: { eventId: single.id, status: 'PICKED_UP', pickedUpAt: new Date() },
  });
  await prisma.uitleenReservation.update({
    where: { id: material },
    data: { eventId: double.id, status: 'PICKED_UP', pickedUpAt: new Date() },
  });
  await prisma.uitleenReservation.update({ where: { id: drinks }, data: { eventId: double.id } });

  // De bestelmail is al binnen voor iemand het nummer doorgeeft.
  const order = await prisma.collectEnGoOrder.create({
    data: {
      reservationNumber: NUMBER,
      source: 'PASTE',
      status: 'NEW',
      customerName: 'VTK Leuven',
      pickupPoint: 'Colruyt Heverlee',
      pickupFrom: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
      rawText: `E2E reservatienummer ${NUMBER}`,
      lines: {
        create: [
          { sortIndex: 0, category: 'Dranken', productName: 'E2E Cantusbier', quantity: 2 },
          { sortIndex: 1, category: 'Snacks', productName: 'E2E Chips zout', quantity: 5 },
        ],
      },
    },
  });
  ids.order = order.id;
});

test.afterAll(async () => {
  if (process.env.E2E_KEEP === '1') return;
  const prisma = db();
  await prisma.collectEnGoOrder.deleteMany({ where: { id: ids.order } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: ids.reservations } } });
  await prisma.uitleenEvent.deleteMany({ where: { id: { in: ids.events } } });
});

/** Wacht tot React het veld overnam; een klik ervoor gaat verloren. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[name="collectGoOrderNumber"]');
    return input !== null && Object.keys(input).some((key) => key.startsWith('__reactProps'));
  });
}

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.getByRole('heading', { name: 'Collect&Go' }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: shot(`${name}-${width}-${scheme}`), fullPage: true });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });
}

test('Carol geeft op Mijn evenementen het nummer door bij een afgehaalde aanvraag', async ({ page }) => {
  await loginAs(page, 'post');
  await gotoReady(page, '/evenementen');
  await page.getByRole('link', { name: new RegExp(SINGLE) }).click();
  await expect(page.getByRole('heading', { level: 1, name: SINGLE })).toBeVisible();

  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Collect&Go' }) });
  // Eén aanvraag: het veld staat op het niveau van het evenement, zonder keuze.
  await expect(section.getByRole('textbox', { name: 'Collect&Go-ordernummer' })).toHaveCount(1);
  await expect(section.getByRole('textbox', { name: 'Collect&Go-ordernummer' })).toHaveValue('');
  await expect(section).not.toContainText('Bestelmail');
  await hydrated(page);

  const field = section.getByRole('textbox', { name: 'Collect&Go-ordernummer' });
  const submit = section.getByRole('button', { name: 'Doorgeven' });
  await expect(submit).toBeDisabled();
  await field.fill(`${NUMBER.slice(0, 3)} ${NUMBER.slice(3)}`);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(
    page.getByText('Collect&Go-nummer doorgegeven. De bestelmail is al binnen; de producten staan nu bij deze aanvraag.')
  ).toBeVisible();

  await page.reload();
  await expect(section.getByRole('textbox', { name: 'Collect&Go-ordernummer' })).toHaveValue(NUMBER);
  await expect(section).toContainText('Binnen: 2 producten');
  await expect(section.getByRole('button', { name: 'Wijzigen' })).toBeDisabled();

  const reservation = await db().uitleenReservation.findUniqueOrThrow({ where: { id: ids.reservations[0] } });
  expect(reservation).toMatchObject({ collectGoOrderNumber: NUMBER, status: 'PICKED_UP' });
  expect(await db().collectEnGoOrder.findUniqueOrThrow({ where: { id: ids.order } })).toMatchObject({
    reservationId: ids.reservations[0],
    eventId: ids.events[0],
  });

  await shots(page, 'cg-achteraf-evenement');
});

test('de afgehaalde aanvraag zelf toont het nummer, de producten en het veld om te wijzigen', async ({ page }) => {
  await loginAs(page, 'post');
  await gotoReady(page, `/reservaties/${ids.reservations[0]}`);
  await expect(page.getByText('E2E Cantusbier')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Collect&Go-ordernummer' })).toHaveValue(NUMBER);
  await hydrated(page);

  // Leegmaken wordt "Wissen", en dat vraagt eerst wat er weggaat.
  await page.getByRole('textbox', { name: 'Collect&Go-ordernummer' }).fill('');
  await page.getByRole('button', { name: 'Wissen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`Weg: het nummer ${NUMBER}`);
  await page.screenshot({ path: shot('cg-achteraf-aanvraag-wissen'), fullPage: true });
  await dialog.getByRole('button', { name: 'Annuleren' }).click();
  expect((await db().uitleenReservation.findUniqueOrThrow({ where: { id: ids.reservations[0] } })).collectGoOrderNumber).toBe(
    NUMBER
  );
});

test('met twee aanvragen staat het veld bij elke aanvraag', async ({ page }) => {
  await loginAs(page, 'post');
  await gotoReady(page, `/evenementen/${ids.events[1]}`);
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Collect&Go' }) });
  await expect(section.getByRole('heading', { level: 3 })).toHaveText(['Materiaal', 'Flesserke']);
  await expect(section.getByRole('textbox')).toHaveCount(2);
  await shots(page, 'cg-achteraf-twee');
});
