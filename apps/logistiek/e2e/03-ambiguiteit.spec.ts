import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeViolations, duplicateNames, fieldSpecificError, visibleControls } from './support/audit';
import { createMemberRequest, createTripRequest, ITEMS } from './support/data';
import { loginAs, shot } from './support/session';

/**
 * Is elk formulier in te vullen zonder te raden? Per formulierpagina, op een
 * laptop en op een telefoon:
 *
 * - elk zichtbaar veld heeft een naam (wat een screenreader voorleest, en wat
 *   `getByLabel` vindt), en een label omvat niet twee velden (dan leest de
 *   naam de waarde van het andere veld mee, zoals "Van --:--");
 * - binnen één formulier heten geen twee velden hetzelfde;
 * - een verplicht veld staat als verplicht gemarkeerd (`required` of
 *   `aria-required`), niet enkel in de tekst;
 * - leeg verzenden wijst het veld aan dat ontbreekt (`aria-invalid` of
 *   `aria-describedby`), niet enkel een losse melding;
 * - axe vindt geen WCAG 2.2 AA-fouten in het formulier.
 *
 * Wat hier faalt omdat het product echt onduidelijk is, staat als `test.fail()`
 * met de reden erbij, zodat de suite groen blijft en de test vanzelf rood wordt
 * zodra iemand het oplost (dan haal je de `test.fail()` weg).
 */

const RUN = Date.now().toString(36).slice(-5);

type FormPage = {
  key: string;
  persona: 'post' | 'logistiek';
  /** Pad, of een functie die eerst eigen testdata aanmaakt. */
  path: () => Promise<string>;
  /** Waar het formulier staat. */
  scope: (page: Page) => Locator;
  /** Wat je doet voor de velden verschijnen (bv. een categorie openen). */
  prepare?: (page: Page) => Promise<void>;
  /** Namen van verplichte velden. */
  required: RegExp[];
  /** De knop die je leeg indrukt. */
  submit: (scope: Locator) => Locator;
};

const PAGES: FormPage[] = [
  {
    key: 'lid-materiaal',
    persona: 'post',
    path: async () => '/materiaal',
    scope: (page) => page.getByRole('main'),
    prepare: async (page) => {
      await page.getByRole('button', { name: /E2E Feestmateriaal/ }).click();
      await expect(page.getByRole('spinbutton', { name: `Aantal: ${ITEMS.statafel}` })).toBeVisible();
    },
    required: [/^Evenement \/ activiteit$/, /^Afhalen op/, /^Terugbrengen op/],
    submit: (scope) => scope.getByRole('button', { name: 'Aanvraag indienen' }),
  },
  {
    key: 'lid-flesserke',
    persona: 'post',
    path: async () => '/flesserke',
    scope: (page) => page.getByRole('main'),
    required: [/^Evenement \/ activiteit$/, /^Klaarzetten tegen/],
    submit: (scope) => scope.getByRole('button', { name: 'Aanvraag indienen' }),
  },
  {
    key: 'lid-vervoer',
    persona: 'post',
    path: async () => '/vervoer',
    scope: (page) => page.getByRole('main'),
    required: [/^Van\b/, /^Startuur$/, /^Tot\b/, /^Einduur$/, /^Waarvoor dient de rit\?$/],
    submit: (scope) => scope.getByRole('button', { name: 'Rit aanvragen' }),
  },
  {
    key: 'beheer-aanvraag',
    persona: 'logistiek',
    path: async () => {
      const id = await createMemberRequest({
        eventName: `E2E Formuliercheck ${RUN}`,
        pickupInDays: 60,
        returnInDays: 61,
        lines: [
          { item: ITEMS.statafel, quantity: 2 },
          { item: ITEMS.kabel, quantity: 1 },
        ],
      });
      return `/beheer/aanvragen/${id}`;
    },
    scope: (page) => page.getByRole('main'),
    required: [/^Reden \(verplicht/],
    submit: (scope) => scope.getByRole('button', { name: 'Afwijzen', exact: true }),
  },
  {
    key: 'beheer-rit',
    persona: 'logistiek',
    path: async () => {
      const purpose = `E2E Formuliercheck rit ${RUN}`;
      const id = await createTripRequest({ purpose, inDays: 61, from: '14:00', to: '15:00' });
      return `/beheer/vervoer?rit=${id}`;
    },
    scope: (page) => page.getByRole('region', { name: /^Rit: E2E Formuliercheck rit/ }),
    required: [/^Reden \(verplicht/],
    submit: (scope) => scope.getByRole('button', { name: 'Afwijzen', exact: true }),
  },
];

const VIEWPORTS = [
  { label: 'laptop', width: 1280, height: 800 },
  { label: 'telefoon', width: 390, height: 844 },
] as const;

/**
 * Wat op dit moment echt fout is, per pagina en per controle. Een sleutel hier
 * maakt van die test een `test.fail()`; de reden komt in het verslag.
 */
const KNOWN: Record<string, string> = {
  // Lid: materiaal
  'lid-materiaal:naam': 'De keuzelijst om op categorie te filteren (naast "Zoek materiaal...") heeft geen label.',
  'lid-materiaal:lek':
    'Eén <label> omvat de datum en de keuzelijst van het dagdeel: de datum heet "Afhalen op Dagdeel?" en "Terugbrengen op Dagdeel?".',
  'lid-materiaal:verplicht':
    'Evenement / activiteit, Afhalen op en Terugbrengen op zijn verplicht, maar hebben geen required of aria-required.',
  'lid-materiaal:leeg':
    'Leeg indienen toont "Geef je activiteit een naam." onder de knop, maar het veld krijgt geen aria-invalid of aria-describedby en de focus blijft op de knop.',
  'lid-materiaal:axe':
    'axe: de foto van elke categoriekaart is een link zonder tekst (link-name, 4x) en de categoriefilter heeft geen naam (select-name).',
  // Lid: flesserke
  'lid-flesserke:naam': 'De keuzelijst om op categorie te filteren heeft geen label.',
  'lid-flesserke:lek': 'Eén <label> omvat datum en dagdeel: de datum heet "Klaarzetten tegen Dagdeel?".',
  'lid-flesserke:verplicht': 'Evenement / activiteit en Klaarzetten tegen hebben geen required of aria-required.',
  'lid-flesserke:leeg':
    'Leeg indienen toont "Geef je activiteit een naam." maar wijst het veld niet aan (geen aria-invalid, focus blijft op de knop).',
  'lid-flesserke:axe': 'axe: de categoriefilter heeft geen naam (select-name).',
  // Lid: vervoer
  'lid-vervoer:lek': 'Eén <label> omvat datum en uur: de datums heten "Van --:--" en "Tot --:--".',
  'lid-vervoer:verplicht': 'Van, Startuur, Tot, Einduur en "Waarvoor dient de rit?" hebben geen required of aria-required.',
  // Beheer: aanvraag
  'beheer-aanvraag:dubbel':
    'Het notaveld per materiaallijn heet bij elke lijn "Logi:", zonder de naam van het item: wie met een screenreader of getByLabel zoekt, weet niet bij welke lijn.',
  'beheer-aanvraag:verplicht': 'Het veld "Reden (verplicht, ...)" bij Afwijzen zegt verplicht in de tekst, maar heeft geen required.',
  'beheer-aanvraag:leeg':
    'Afwijzen zonder reden toont een rode melding, maar het redenveld krijgt geen aria-invalid en de focus gaat naar body.',
  // Beheer: rit
  'beheer-rit:lek': 'Eén <label> omvat datum en uur bij Goedkeuren: de datums heten "Van 14:00" en "Tot 15:00".',
  'beheer-rit:verplicht': 'Het veld "Reden (verplicht, ...)" bij Afwijzen heeft geen required.',
  'beheer-rit:leeg': 'Afwijzen zonder reden toont een melding, maar wijst het redenveld niet aan (geen aria-invalid, focus op body).',
};

async function open(page: Page, form: FormPage, path: string): Promise<Locator> {
  await loginAs(page, form.persona);
  await page.goto(path);
  const scope = form.scope(page);
  await expect(scope).toBeVisible();
  await form.prepare?.(page);
  return scope;
}

for (const viewport of VIEWPORTS) {
  test.describe(`op een ${viewport.label} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const form of PAGES) {
      test.describe(form.key, () => {
        let path = '';
        test.beforeAll(async () => {
          path = await form.path();
        });

        const check = (name: string, id: string, body: (page: Page, scope: Locator) => Promise<void>) => {
          const known = KNOWN[`${form.key}:${id}`] ?? KNOWN[`${form.key}:${id}:${viewport.label}`];
          test(name, async ({ page }, info) => {
            if (known) info.annotations.push({ type: 'probleem', description: known });
            test.fail(Boolean(known), known);
            const scope = await open(page, form, path);
            await body(page, scope);
          });
        };

        check('elk veld heeft een naam', 'naam', async (page, scope) => {
          const controls = await visibleControls(page, scope);
          const unnamed = controls.filter((control) => !control.name).map((c) => `${c.tag}[${c.type}]`);
          expect(unnamed, 'velden zonder toegankelijke naam').toEqual([]);
        });

        check('geen label dat twee velden omvat', 'lek', async (page, scope) => {
          const controls = await visibleControls(page, scope);
          const shared = controls.filter((control) => control.sharedLabel).map((control) => control.name);
          expect(shared, 'naam waarin de waarde van een ander veld meegelezen wordt').toEqual([]);
        });

        check('geen twee velden met dezelfde naam', 'dubbel', async (page, scope) => {
          const controls = await visibleControls(page, scope);
          expect(duplicateNames(controls), 'dubbele namen binnen een formulier').toEqual([]);
        });

        check('verplichte velden staan als verplicht gemarkeerd', 'verplicht', async (page, scope) => {
          const controls = await visibleControls(page, scope);
          const report = form.required.map((pattern) => {
            const match = controls.find((control) => pattern.test(control.name));
            return { veld: String(pattern), gevonden: match?.name ?? null, verplicht: match?.required ?? false };
          });
          expect(report.filter((entry) => !entry.gevonden), 'verplicht veld niet gevonden op zijn naam').toEqual([]);
          expect(report.filter((entry) => !entry.verplicht), 'verplicht veld zonder required/aria-required').toEqual([]);
        });

        check('leeg verzenden wijst het ontbrekende veld aan', 'leeg', async (page, scope) => {
          await form.submit(scope).click();
          // Wacht op een reactie van het formulier (melding of fout op het veld).
          await expect
            .poll(async () => (await fieldSpecificError(page, scope)).ok || (await page.getByRole('alert').count()) > 0)
            .toBe(true);
          await page.screenshot({ path: shot(`leeg-${form.key}-${viewport.label}`), fullPage: true });
          const result = await fieldSpecificError(page, scope);
          expect(result.ok, result.detail).toBe(true);
        });

        check('axe vindt geen WCAG 2.2 AA-fouten', 'axe', async (page, scope) => {
          expect(await axeViolations(page, scope)).toEqual([]);
        });
      });
    }
  });
}
