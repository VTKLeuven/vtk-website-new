import { expect, type Page, test } from '@playwright/test';
import { db, ITEMS } from './support/data';
import { gotoReady, loginAs, shot } from './support/session';

/**
 * Sjablonen met materiaal uit het depot van de provincie (D15): Logistiek zet
 * in de editor een artikel uit het depot naast materiaal uit de loods, een
 * postlid past dat sjabloon toe op /materiaal, ziet de depotlijn in de groep
 * "Uit het depot (provincie)" en maakt van zijn mandje een nieuw sjabloon, en
 * "Bewaar als sjabloon" op een gemengde aanvraag neemt beide soorten mee.
 *
 * Het artikel is een eigen rij (`E2E ...`); de test praat nooit met de site van
 * de provincie.
 */

const RUN = Date.now().toString(36).slice(-5);
const TEMPLATE = `E2E Sjabloon depot ${RUN}`;
const FROM_REQUEST = `E2E Sjabloon uit aanvraag ${RUN}`;
const FROM_CART = `E2E Sjabloon uit mandje ${RUN}`;
const EVENT = `E2E Depot sjabloon ${RUN}`;
const TENT = { id: `e2e-sjabloon-tent-${RUN}`, rentMagicId: `E2S${RUN}1`, name: `E2E Sjabloontent ${RUN}` };

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await db().provincieItem.create({
    data: {
      id: TENT.id,
      rentMagicId: TENT.rentMagicId,
      name: TENT.name,
      brand: 'E2E Tenten',
      categoryName: 'E2E Tenten',
      warehouses: ['Leuven'],
      periodPrices: [{ label: 'Weekend', price: 'EUR 88,88' }],
      maxPerCustomer: 2,
      itemUrl: 'https://example.invalid/e2e-sjabloontent',
      lastSeenAt: new Date(),
    },
  });
});

test.afterAll(async () => {
  if (process.env.E2E_KEEP === '1') return;
  // Eerst de sjablonen en de aanvraag: hun lijnen houden het artikel vast.
  await db().uitleenRequestTemplate.deleteMany({ where: { name: { in: [TEMPLATE, FROM_REQUEST, FROM_CART] } } });
  await db().uitleenReservation.deleteMany({ where: { eventName: EVENT } });
  await db().provincieItem.deleteMany({ where: { id: TENT.id } });
});

function editorOf(page: Page) {
  return page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nieuw sjabloon' }) });
}

test('Logistiek zet in de editor een artikel uit het depot naast materiaal uit de loods', async ({ page }) => {
  await loginAs(page, 'logistiek');
  await gotoReady(page, '/beheer/sjablonen');
  await page.getByRole('button', { name: 'Nieuw sjabloon' }).click();
  const editor = editorOf(page);
  await editor.getByLabel('Naam', { exact: true }).fill(TEMPLATE);

  // Dezelfde keuze als op /materiaal, maar als knoppen in het formulier.
  const sources = editor.getByRole('group', { name: 'Waar komt het vandaan?' });
  await expect(sources.getByRole('button', { name: 'Loods' })).toHaveAttribute('aria-pressed', 'true');
  await sources.getByRole('button', { name: 'Depot' }).click();
  await expect(sources.getByRole('button', { name: 'Depot' })).toHaveAttribute('aria-pressed', 'true');
  await editor.getByRole('searchbox').fill(TENT.name);
  await editor.getByRole('button', { name: `Meer: ${TENT.name}` }).click();
  await editor.getByRole('button', { name: `Meer: ${TENT.name}` }).click();
  // Het maximum van de provincie: de plusknop houdt op. Geen prijzen (D14).
  await expect(editor.getByRole('spinbutton', { name: `Aantal: ${TENT.name}` })).toHaveValue('2');
  await expect(editor.getByRole('button', { name: `Meer: ${TENT.name}` })).toBeDisabled();
  await expect(page.getByText('88,88')).toHaveCount(0);

  await sources.getByRole('button', { name: 'Loods' }).click();
  await editor.getByRole('button', { name: /E2E Feestmateriaal/ }).click();
  await editor.getByRole('spinbutton', { name: `Aantal: ${ITEMS.statafel}` }).fill('3');
  await expect(editor.getByRole('heading', { name: 'Uit de loods' })).toBeVisible();
  await expect(editor.getByRole('heading', { name: 'Uit het depot (provincie)' })).toBeVisible();
  await page.screenshot({ path: shot('sjabloon-editor-depot'), fullPage: true });

  await editor.getByRole('button', { name: 'Sjabloon aanmaken' }).click();
  await expect(page.getByText(/Sjabloon aangemaakt/)).toBeVisible();
  const template = await db().uitleenRequestTemplate.findFirstOrThrow({
    where: { name: TEMPLATE },
    include: { lines: { include: { item: true } }, depotLines: true },
  });
  expect(template.lines.map((line) => [line.item.name, line.quantity])).toEqual([[ITEMS.statafel, 3]]);
  expect(template.depotLines.map((line) => [line.provincieItemId, line.quantity])).toEqual([[TENT.id, 2]]);

  // In de lijst in twee groepen, zoals in "Jouw aanvraag".
  const row = page.getByRole('listitem').filter({ hasText: TEMPLATE });
  await expect(row).toContainText('Uit het depot (provincie)');
  await expect(row).toContainText(`2× ${TENT.name}`);
  await expect(row).toContainText(`3× ${ITEMS.statafel}`);
});

test('een postlid past het sjabloon toe, ziet de tent in de groep van het depot en bewaart zijn mandje', async ({ page }) => {
  await loginAs(page, 'post');
  await gotoReady(page, '/materiaal');
  await page.getByRole('combobox', { name: 'Sjabloon' }).selectOption({ label: TEMPLATE });

  const notice = page.getByRole('status').filter({ hasText: `${TEMPLATE} is toegevoegd` });
  await expect(notice).toContainText('Uit het depot (provincie)');
  await expect(notice).toContainText(`2× ${TENT.name}`);

  const aside = page.getByRole('complementary');
  await expect(aside.getByRole('heading', { name: 'Uit het depot (provincie)' })).toBeVisible();
  await expect(aside).toContainText(`${TENT.name} × 2`);
  await expect(aside.getByRole('heading', { name: 'Uit de loods' })).toBeVisible();
  await expect(aside).toContainText(`${ITEMS.statafel} × 3`);
  // De drie weken van het depot, zoals bij elke aanvraag met een depotlijn.
  await expect(aside).toContainText('Vraag depotmateriaal minstens 3 weken op voorhand aan');
  await page.screenshot({ path: shot('sjabloon-toegepast-depot'), fullPage: true });

  // "Sjabloon maken" uit het mandje neemt de tent mee.
  await page.getByRole('combobox', { name: 'Sjabloon' }).selectOption({ value: '__new__' });
  await page.getByLabel('Naam van het sjabloon').fill(FROM_CART);
  await expect(page.getByText('Bewaart de 5 items die je nu koos.')).toBeVisible();
  await page.getByRole('button', { name: 'Sjabloon bewaren' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Sjabloon "${FROM_CART}" bewaard` })).toBeVisible();
  const fromCart = await db().uitleenRequestTemplate.findFirstOrThrow({
    where: { name: FROM_CART },
    include: { lines: { include: { item: true } }, depotLines: true },
  });
  expect(fromCart.lines.map((line) => [line.item.name, line.quantity])).toEqual([[ITEMS.statafel, 3]]);
  expect(fromCart.depotLines.map((line) => [line.provincieItemId, line.quantity])).toEqual([[TENT.id, 2]]);

  // "Toch niet" haalt het sjabloon weg, ook uit het depot.
  await notice.getByRole('button', { name: 'Toch niet' }).click();
  await expect(aside.getByRole('heading', { name: 'Uit het depot (provincie)' })).toHaveCount(0);
  await expect(aside).not.toContainText(TENT.name);
  await expect(aside).not.toContainText(ITEMS.statafel);
});

test('"Bewaar als sjabloon" op een gemengde aanvraag neemt de loods en het depot mee', async ({ page }) => {
  const prisma = db();
  const [group, statafel] = await Promise.all([
    prisma.group.findFirst({ where: { code: 'SPORT' }, select: { id: true } }),
    prisma.uitleenItem.findFirstOrThrow({ where: { name: ITEMS.statafel } }),
  ]);
  const inDays = (days: number) => {
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(
      new Date(Date.now() + days * 24 * 60 * 60 * 1000)
    );
    return new Date(`${local}T00:00:00.000Z`);
  };
  const reservation = await prisma.uitleenReservation.create({
    data: {
      userId: 'test-user-post',
      requesterType: 'INTERN',
      groupId: group?.id ?? null,
      eventName: EVENT,
      pickupDate: inDays(30),
      returnDate: inDays(32),
      totalPriceCents: 0,
      totalDepositCents: 0,
      lines: {
        create: [{ itemId: statafel.id, itemName: statafel.name, quantity: 4, unitPriceCents: 0, unitDepositCents: 0 }],
      },
      depotLines: {
        create: [{ provincieItemId: TENT.id, itemName: TENT.name, rentMagicId: TENT.rentMagicId, quantity: 1 }],
      },
    },
  });

  await loginAs(page, 'logistiek');
  await gotoReady(page, `/beheer/aanvragen/${reservation.id}`);
  await page.getByRole('button', { name: 'Bewaar als sjabloon' }).click();
  const form = page.locator('form').filter({ hasText: 'Bewaren als sjabloon' });
  await expect(form).toContainText('uit de loods en uit het depot van de provincie');
  await form.getByLabel('Naam', { exact: true }).fill(FROM_REQUEST);
  await form.getByRole('button', { name: 'Sjabloon bewaren' }).click();
  await expect(page.getByText(/Sjabloon bewaard/)).toBeVisible();

  const template = await prisma.uitleenRequestTemplate.findFirstOrThrow({
    where: { name: FROM_REQUEST },
    include: { lines: true, depotLines: true },
  });
  expect(template.lines.map((line) => [line.itemId, line.quantity])).toEqual([[statafel.id, 4]]);
  expect(template.depotLines.map((line) => [line.provincieItemId, line.quantity])).toEqual([[TENT.id, 1]]);

  await gotoReady(page, '/beheer/sjablonen');
  const row = page.getByRole('listitem').filter({ hasText: FROM_REQUEST });
  await expect(row).toContainText('Uit het depot (provincie)');
  await expect(row).toContainText(`1× ${TENT.name}`);
  await page.screenshot({ path: shot('sjabloon-lijst-depot'), fullPage: true });
});
