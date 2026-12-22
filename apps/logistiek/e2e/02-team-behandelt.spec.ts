import { expect, test, type Page } from '@playwright/test';
import { createMemberRequest, createTripRequest, db, FLESSERKE, ITEMS } from './support/data';
import { gotoReady, loginAs, shot } from './support/session';

/**
 * Een lid van Logistiek (Alice) behandelt wat de posten indienden, zoals het nu
 * per mail gaat: goedkeuren, iets niet toekennen omdat het op is, een dubbele
 * aanvraag afwijzen, een botsing oplossen door te verzetten, een aantal
 * aanpassen, en daarna klaarzetten, meegeven en terugnemen.
 *
 * De aanvragen zelf komen rechtstreeks in de databank (`createMemberRequest`):
 * het indienen door het scherm test `01-lid-aanvragen.spec.ts` al. Elk scenario
 * maakt zijn eigen aanvragen, met een eigen naam, zodat het los kan draaien.
 */

const RUN = Date.now().toString(36).slice(-5);

async function openRequest(page: Page, id: string) {
  await gotoReady(page, `/beheer/aanvragen/${id}`);
  await expect(page.getByText('Aangevraagd').first()).toBeVisible();
}

function line(page: Page, itemName: string) {
  return page.getByRole('listitem').filter({ hasText: itemName }).first();
}

test('Logistiek keurt goed, maar kent de frigo niet toe omdat ze op is', async ({ page }) => {
  // Vorige week ging er al een aanvraag door die beide frigo's vasthoudt.
  await createMemberRequest({
    eventName: `E2E Cantus ${RUN}`,
    groupCode: 'CULTUUR',
    user: 'test-user-beide',
    status: 'APPROVED',
    pickupInDays: 24,
    returnInDays: 25,
    lines: [{ item: ITEMS.frigo, quantity: 2 }],
  });
  const id = await createMemberRequest({
    eventName: `E2E Sportgala ${RUN}`,
    pickupInDays: 24,
    returnInDays: 25,
    lines: [
      { item: ITEMS.statafel, quantity: 6 },
      { item: ITEMS.frigo, quantity: 1 },
    ],
  });

  await loginAs(page, 'logistiek');
  await openRequest(page, id);
  await expect(line(page, ITEMS.frigo)).toContainText('0 beschikbaar');
  await expect(page.getByRole('heading', { name: 'Botst met een andere aanvraag' })).toBeVisible();

  // Eerst de reden bij de lijn, dan "Niet toekennen".
  await line(page, ITEMS.frigo).getByRole('textbox').fill('Op: beide frigo\'s staan al op de Cantus.');
  await line(page, ITEMS.frigo).getByRole('button', { name: 'Niet toekennen' }).click();
  await expect(line(page, ITEMS.frigo).getByRole('button', { name: 'Toch toekennen' })).toBeVisible();
  await page.screenshot({ path: shot('team-lijn-niet-toegekend'), fullPage: true });

  await page.getByLabel('Nota voor het lid (optioneel)', { exact: true }).fill('Frigo is op; vraag eens bij Theokot.');
  await page.getByRole('button', { name: 'Goedkeuren', exact: true }).click();

  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('APPROVED');
  const lines = await db().uitleenReservationLine.findMany({ where: { reservationId: id } });
  const frigo = lines.find((entry) => entry.itemName === ITEMS.frigo);
  expect(frigo?.lineStatus).toBe('REJECTED');
  expect(frigo?.adminNote).toContain('Op:');
  expect(lines.find((entry) => entry.itemName === ITEMS.statafel)?.lineStatus).not.toBe('REJECTED');
});

test('Logistiek wijst een dubbele aanvraag af, en moet daar een reden bij geven', async ({ page }) => {
  const id = await createMemberRequest({
    eventName: `E2E Quiz ${RUN} (dubbel)`,
    pickupInDays: 30,
    returnInDays: 31,
    lines: [{ item: ITEMS.kabel, quantity: 2 }],
  });

  await loginAs(page, 'logistiek');
  await openRequest(page, id);

  // Zonder reden: er moet een zichtbare fout komen, en de status blijft staan.
  // (Of die fout ook aan het veld hangt, test `03-ambiguiteit.spec.ts`.)
  await page.getByRole('button', { name: 'Afwijzen', exact: true }).click();
  const reason = page.getByLabel('Reden (verplicht, zichtbaar voor het lid)', { exact: true });
  await expect(page.getByRole('alert').filter({ hasText: 'Geef een reden mee' })).toBeVisible();
  expect((await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status).toBe('REQUESTED');

  await reason.fill('Dubbel: dezelfde aanvraag staat er al onder E2E Quiz.');
  await page.getByRole('button', { name: 'Afwijzen', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('REJECTED');
  await page.screenshot({ path: shot('team-afgewezen-dubbel'), fullPage: true });
});

test('Logistiek lost een botsing op door de andere aanvraag een dag te verzetten', async ({ page }) => {
  const blocker = await createMemberRequest({
    eventName: `E2E Revue ${RUN}`,
    groupCode: 'REVUE',
    user: 'test-user-beide',
    pickupInDays: 40,
    returnInDays: 41,
    lines: [{ item: ITEMS.tap, quantity: 4 }],
  });
  const id = await createMemberRequest({
    eventName: `E2E Fakbarquiz ${RUN}`,
    pickupInDays: 40,
    returnInDays: 41,
    lines: [{ item: ITEMS.tap, quantity: 2 }],
  });
  // De eerste is al goedgekeurd: alle taps zijn weg voor die dagen.
  await db().uitleenReservation.update({ where: { id: blocker }, data: { status: 'APPROVED' } });

  await loginAs(page, 'logistiek');
  await openRequest(page, id);
  await expect(page.getByRole('heading', { name: 'Botst met een andere aanvraag' })).toBeVisible();

  // Het blok van de andere aanvraag: daar verzetten we de datums.
  const other = page.locator('div, section, li').filter({ hasText: `E2E Revue ${RUN}` }).filter({
    has: page.getByRole('button', { name: 'Verschuiven' }),
  }).last();
  const pickup = other.getByRole('textbox', { name: 'Afhalen' });
  const ret = other.getByRole('textbox', { name: 'Terugbrengen' });
  const before = await pickup.inputValue();
  const shiftDay = (value: string, days: number) => {
    const date = new Date(`${value}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  await pickup.fill(shiftDay(before, 2));
  await ret.fill(shiftDay(before, 3));
  await other.getByRole('button', { name: 'Past dit?' }).click();
  await expect(other).toContainText(/Past|past/);
  await page.screenshot({ path: shot('team-verzetten-past'), fullPage: true });
  await other.getByRole('button', { name: 'Verschuiven' }).click();

  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id: blocker } })).pickupDate.toISOString().slice(0, 10))
    .toBe(shiftDay(before, 2));

  // Nu past de eigen aanvraag, en kan ze gewoon goedgekeurd worden.
  await page.reload();
  await page.getByRole('button', { name: 'Goedkeuren', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('APPROVED');
});

test('Logistiek past het aantal statafels aan in de aanvraag', async ({ page }) => {
  const id = await createMemberRequest({
    eventName: `E2E BBQ ${RUN}`,
    pickupInDays: 35,
    returnInDays: 36,
    lines: [{ item: ITEMS.statafel, quantity: 12 }],
  });

  await loginAs(page, 'logistiek');
  await openRequest(page, id);
  // Het aantal staat rechtstreeks in de lijn; "Aantal bewaren" verschijnt pas na een wijziging.
  const field = line(page, ITEMS.statafel).getByRole('spinbutton', { name: `Aantal: ${ITEMS.statafel}` });
  await field.fill('8');
  await field.blur();
  await page.getByRole('button', { name: 'Aantal bewaren' }).click();
  await page.screenshot({ path: shot('team-aantal-aanpassen'), fullPage: true });

  await expect
    .poll(async () => (await db().uitleenReservationLine.findFirstOrThrow({ where: { reservationId: id } })).quantity)
    .toBe(8);
});

test('klaarzetten, meegeven en terugnemen, met het flesserke dat ongeopend terugkomt', async ({ page }) => {
  const id = await createMemberRequest({
    eventName: `E2E Galabal afbraak ${RUN}`,
    pickupInDays: 45,
    returnInDays: 46,
    lines: [{ item: ITEMS.kabel, quantity: 3 }],
    flesserke: [{ item: FLESSERKE.cola, quantity: 10 }],
  });
  const colaBefore = (await db().uitleenFlesserkeItem.findFirstOrThrow({ where: { name: FLESSERKE.cola } })).quantity;

  await loginAs(page, 'logistiek');
  await openRequest(page, id);
  await page.getByRole('button', { name: 'Goedkeuren', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('APPROVED');
  await page.reload();

  // Klaarzetten per lijn.
  const checkbox = page.getByRole('checkbox', { name: new RegExp(ITEMS.kabel) });
  await checkbox.check();
  await expect
    .poll(async () => (await db().uitleenReservationLine.findFirstOrThrow({ where: { reservationId: id } })).preparedAt)
    .not.toBeNull();

  await page.getByRole('button', { name: 'Markeer als afgehaald' }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('PICKED_UP');
  await page.reload();

  // Van de 10 cola komen er 4 ongeopend terug: 6 verbruikt.
  await page.getByRole('spinbutton', { name: new RegExp(FLESSERKE.cola) }).fill('4');
  await page.screenshot({ path: shot('team-terugnemen-flesserke'), fullPage: true });
  await page.getByRole('button', { name: 'Markeer als teruggebracht' }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('RETURNED');
  const colaAfter = (await db().uitleenFlesserkeItem.findFirstOrThrow({ where: { name: FLESSERKE.cola } })).quantity;
  expect(colaBefore - colaAfter).toBe(6);
});

function tripPanel(page: Page, purpose: string) {
  return page.getByRole('region', { name: `Rit: ${purpose}` });
}

test('Logistiek keurt een rit goed en zet er meteen een chauffeur op', async ({ page }) => {
  const purpose = `E2E Leeggoed ${RUN}`;
  const id = await createTripRequest({ purpose, inDays: 52, from: '09:00', to: '11:00' });

  await loginAs(page, 'logistiek');
  await gotoReady(page, `/beheer/vervoer?rit=${id}`);
  const panel = tripPanel(page, purpose);
  await expect(panel.getByText('Aangevraagd')).toBeVisible();

  const driver = panel.getByRole('combobox', { name: /^Chauffeur/ });
  const firstDriver = await driver.locator('option:not([value=""])').first().getAttribute('value');
  expect(firstDriver, 'er staat minstens een chauffeur in de lijst').toBeTruthy();
  await driver.selectOption(firstDriver!);
  await panel.getByRole('button', { name: 'Goedkeuren', exact: true }).click();

  await expect
    .poll(async () => db().uitleenTransportBooking.findUniqueOrThrow({ where: { id } }))
    .toMatchObject({ status: 'APPROVED', driverId: firstDriver });
  await page.screenshot({ path: shot('team-rit-goedgekeurd'), fullPage: true });
});

test('een rit die met een andere botst, gaat pas door na het vinkje "Toch goedkeuren"', async ({ page }) => {
  const first = `E2E Kar voormiddag ${RUN}`;
  const second = `E2E Kar middag ${RUN}`;
  await createTripRequest({ purpose: first, inDays: 53, from: '10:00', to: '12:00', status: 'APPROVED' });
  const id = await createTripRequest({ purpose: second, inDays: 53, from: '11:00', to: '13:00' });

  await loginAs(page, 'logistiek');
  await gotoReady(page, `/beheer/vervoer?rit=${id}`);
  const panel = tripPanel(page, second);
  // Het paneel waarschuwt al voor de klik.
  await expect(panel.getByText('Dit voertuig staat die dag al vast:')).toBeVisible();
  await expect(panel.getByText(first)).toBeVisible();

  await panel.getByRole('button', { name: 'Goedkeuren', exact: true }).click();
  const override = panel.getByRole('checkbox', { name: /Toch goedkeuren/ });
  await expect(override).toBeVisible();
  expect((await db().uitleenTransportBooking.findUniqueOrThrow({ where: { id } })).status).toBe('REQUESTED');
  await page.screenshot({ path: shot('team-rit-overlap'), fullPage: true });

  await override.check();
  await panel.getByRole('button', { name: 'Goedkeuren', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenTransportBooking.findUniqueOrThrow({ where: { id } })).status)
    .toBe('APPROVED');
});
