import { expect, test, type Page } from '@playwright/test';
import { createMemberRequest, db, FLESSERKE } from './support/data';
import { gotoReady, loginAs, shot } from './support/session';

/**
 * Een flesserke-aanvraag per lijn beslissen (M26): Alice (Logistiek) vinkt een
 * lijn af, verlaagt een aantal en weigert een product, herlaadt de pagina
 * halverwege om te zien dat alles bewaard is, en bevestigt. Carol (post) ziet
 * tot dan niets veranderen, en daarna wat ze krijgt en wat niet.
 */

const RUN = Date.now().toString(36).slice(-5);

/** Wacht tot React de knoppen van het bord overnam; een klik ervoor doet niets. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const button = document.querySelector('.flk-row button');
    return Boolean(button) && Object.keys(button!).some((key) => key.startsWith('__reactFiber'));
  });
}

function row(page: Page, itemName: string) {
  return page.locator('.flk-row').filter({ hasText: itemName }).first();
}

async function lineOf(id: string, itemName: string) {
  return db().uitleenFlesserkeLine.findFirstOrThrow({ where: { reservationId: id, itemName } });
}

test('Logistiek beslist een flesserke-aanvraag per lijn, met een herlaad halverwege', async ({ page, browser }) => {
  const id = await createMemberRequest({
    eventName: `E2E Cantus flesserke ${RUN}`,
    pickupInDays: 40,
    returnInDays: 41,
    flesserke: [
      { item: FLESSERKE.cola, quantity: 6 },
      { item: FLESSERKE.chips, quantity: 4 },
    ],
  });

  await loginAs(page, 'logistiek');
  // De oude link stuurt door naar de eigen pagina onder Flesserke.
  await gotoReady(page, `/beheer/aanvragen/${id}`);
  await page.waitForURL(`**/beheer/flesserke/aanvragen/${id}`);
  await expect(page.getByRole('heading', { name: `E2E Cantus flesserke ${RUN}` })).toBeVisible();
  await hydrated(page);

  await page.getByRole('button', { name: `Goedkeuren: 6× ${FLESSERKE.cola}` }).click();
  await expect.poll(async () => (await lineOf(id, FLESSERKE.cola)).lineStatus).toBe('APPROVED');

  await page.getByRole('button', { name: `Minder: ${FLESSERKE.cola}` }).click();
  await page.getByRole('button', { name: `Minder: ${FLESSERKE.cola}` }).click();
  await expect
    .poll(async () => {
      const line = await lineOf(id, FLESSERKE.cola);
      return [line.quantity, line.requestedQuantity];
    })
    .toEqual([4, 6]);

  const note = page.getByRole('textbox', { name: `Nota voor het lid: ${FLESSERKE.chips}` });
  await note.fill('Vervalt voor jullie cantus');
  await note.press('Enter');
  await expect.poll(async () => (await lineOf(id, FLESSERKE.chips)).adminNote).toBe('Vervalt voor jullie cantus');
  await page.getByRole('button', { name: `Weigeren: 4× ${FLESSERKE.chips}` }).click();
  await expect.poll(async () => (await lineOf(id, FLESSERKE.chips)).lineStatus).toBe('REJECTED');
  await expect(row(page, FLESSERKE.cola)).toContainText('Bewaard');
  await page.screenshot({ path: shot('team-flesserke-per-lijn'), fullPage: true });

  // Het lid ziet nog niets: wat het vroeg, en geen beslissing.
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  await loginAs(member, 'post');
  await gotoReady(member, `/reservaties/${id}`);
  await expect(member.getByText(`6× ${FLESSERKE.cola}`)).toBeVisible();
  await expect(member.getByText('Flesserke niet toegekend')).toHaveCount(0);

  // Herladen: alles staat er nog.
  await page.reload();
  await hydrated(page);
  await expect(page.getByRole('button', { name: `Goedkeuren: 6× ${FLESSERKE.cola}` })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByRole('button', { name: `Weigeren: 4× ${FLESSERKE.chips}` })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByRole('spinbutton', { name: `Toegekend aantal: ${FLESSERKE.cola}` })).toHaveValue('4');
  await expect(page.getByText('2 van 2 beslist')).toBeVisible();

  await page.getByRole('button', { name: 'Bevestigen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Niet toegekend');
  await dialog.getByRole('textbox').fill('Afhalen in de kelder vanaf 17u.');
  await page.screenshot({ path: shot('team-flesserke-bevestigen'), fullPage: true });
  await dialog.getByRole('button', { name: 'Bevestigen', exact: true }).click();
  await expect
    .poll(async () => (await db().uitleenReservation.findUniqueOrThrow({ where: { id } })).status)
    .toBe('APPROVED');
  await expect(page.getByText('Markeer als afgehaald')).toBeVisible();

  // Nu ziet het lid wat het krijgt en wat niet.
  await member.reload();
  await expect(member.getByText(`4× ${FLESSERKE.cola}`)).toBeVisible();
  await expect(member.getByText('Flesserke niet toegekend')).toBeVisible();
  await expect(member.getByText('Vervalt voor jullie cantus')).toBeVisible();
  await member.screenshot({ path: shot('lid-flesserke-beslist'), fullPage: true });
  await memberContext.close();
});
