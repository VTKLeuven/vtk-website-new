import { expect, type Page } from '@playwright/test';

export type Persona = 'logistiek' | 'post' | 'mechanix' | 'beide' | 'student';

const NAMES: Record<Persona, RegExp> = {
  logistiek: /Alice \(test logistiek\)/,
  post: /Carol \(test post\)/,
  mechanix: /Dave \(test Mechanix\)/,
  beide: /Frank \(test post \+ werkgroep\)/,
  student: /Eve \(test student\)/,
};

/** Meldt aan als een testprofiel via /test-login, zoals een tester dat doet. */
export async function loginAs(page: Page, persona: Persona): Promise<void> {
  await page.goto('/test-login');
  await page.getByRole('button', { name: NAMES[persona] }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/test-login'));
  // De balk bovenaan zegt als wie je kijkt.
  await expect(page.getByText(NAMES[persona]).first()).toBeVisible();
}

/**
 * Opent een pagina en wacht tot React ze overgenomen heeft.
 *
 * De server stuurt formulieren en knoppen die er al zijn voor ze iets doen. Een
 * test klikt sneller dan een mens: op een trage machine viel zo'n klik in dat
 * gat, en dan gebeurde er niets, of verstuurde de browser het formulier zelf.
 * React hangt een `__react...`-sleutel aan elk element dat het overneemt; staat
 * die op elk formulier en elke knop in `main`, dan mag de test beginnen. Het
 * laadskelet (`RouteSkeleton`, `aria-busy`) heeft geen knoppen en telt niet als
 * klaar.
 */
export async function gotoReady(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    if (!main || main.closest('[aria-busy="true"]') || main.querySelector('[aria-busy="true"]')) return false;
    return [...main.querySelectorAll('form, button')].every((element) =>
      Object.keys(element).some((key) => key.startsWith('__react')),
    );
  });
}

/** Een datum `days` dagen vanaf vandaag als `YYYY-MM-DD`, in Belgische tijd. */
export function isoDay(days: number): string {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(date);
}

/** Schermafbeelding voor het verslag, buiten de repo. `E2E_SHOTS` kiest een andere map. */
export function shot(name: string): string {
  const dir = process.env.E2E_SHOTS ?? '/private/tmp/claude-501/s/685602027156/scratchpad/ui-review';
  return `${dir}/${name}.png`;
}
