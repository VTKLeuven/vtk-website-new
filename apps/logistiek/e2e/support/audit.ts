import type { Locator, Page } from '@playwright/test';

// CommonJS-context (Playwright laadt de specs zo): `require` bestaat.
const AXE_PATH = require.resolve('axe-core/axe.min.js');

export type Control = {
  tag: string;
  type: string;
  name: string;
  required: boolean;
  invalid: boolean;
  describedBy: string;
  form: number;
  /** Het `<label>` van dit veld omvat nog een ander veld: zijn waarde lekt in de naam. */
  sharedLabel: boolean;
};

type AxeGlobal = {
  run: (
    context: Element | Document,
    options: unknown
  ) => Promise<{ violations: Array<{ id: string; impact: string | null; help: string; nodes: Array<{ target: unknown[] }> }> }>;
};

async function ensureAxe(page: Page) {
  if (await page.evaluate(() => 'axe' in window)) return;
  await page.addScriptTag({ path: AXE_PATH });
}

/**
 * Elk zichtbaar invulveld binnen `scope`, met de naam die Playwright (en dus
 * `getByLabel`/`getByRole`) eraan geeft, of het als verplicht gemarkeerd staat
 * en in welk `<form>` het zit (-1: geen form).
 */
export async function visibleControls(page: Page, scope: Locator): Promise<Control[]> {
  const meta = await scope.evaluate((root) => {
    const forms = Array.from(document.querySelectorAll('form'));
    document.querySelectorAll('[data-e2e-control]').forEach((el) => el.removeAttribute('data-e2e-control'));
    const fields = Array.from(root.querySelectorAll<HTMLElement>('input, select, textarea')).filter((el) => {
      const type = (el.getAttribute('type') ?? '').toLowerCase();
      if (['hidden', 'submit', 'button', 'reset'].includes(type)) return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && !el.closest('[aria-hidden="true"]');
    });
    return fields.map((el, index) => {
      el.setAttribute('data-e2e-control', String(index));
      const form = el.closest('form');
      return {
        tag: el.tagName.toLowerCase(),
        type: (el.getAttribute('type') ?? '').toLowerCase(),
        required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
        invalid: el.getAttribute('aria-invalid') === 'true',
        describedBy: el.getAttribute('aria-describedby') ?? '',
        form: form ? forms.indexOf(form) : -1,
        sharedLabel: Array.from((el as HTMLInputElement).labels ?? []).some(
          (label) => label.querySelectorAll('input:not([type=hidden]), select, textarea').length > 1
        ),
      };
    });
  });
  const controls: Control[] = [];
  for (const [index, entry] of meta.entries()) {
    const snapshot = await page.locator(`[data-e2e-control="${index}"]`).ariaSnapshot();
    controls.push({ ...entry, name: nameFromSnapshot(snapshot) });
  }
  return controls;
}

/** `- textbox "Naam" [checked]: waarde` of `- 'spinbutton "a: b"': "2"` naar `Naam`. */
function nameFromSnapshot(snapshot: string): string {
  let line = snapshot.split('\n')[0].trim();
  const quoted = line.match(/^- '((?:[^']|'')*)'/);
  if (quoted) line = `- ${quoted[1].replace(/''/g, "'")}`;
  const match = line.match(/^- [\w-]+ "((?:[^"\\]|\\.)*)"(?: \[[^\]]*\])*(?::.*)?$/);
  return match ? match[1].replace(/\\"/g, '"').trim() : '';
}

/** Namen die binnen hetzelfde formulier meer dan eens voorkomen. */
export function duplicateNames(controls: Control[]): string[] {
  const seen = new Map<string, number>();
  for (const control of controls) {
    if (!control.name) continue;
    // Radioknoppen en vinkjes in een groep mogen dezelfde vraag delen; hun
    // naam is het antwoord, en dat verschilt.
    const key = `${control.form}|${control.name}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen.entries()].filter(([, count]) => count > 1).map(([key, count]) => `${key.split('|')[1]} (${count}x)`);
}

/** WCAG 2.2 AA via axe, enkel binnen `scope`. */
export async function axeViolations(page: Page, scope: Locator): Promise<string[]> {
  await ensureAxe(page);
  return scope.evaluate(async (root) => {
    const axe = (window as unknown as { axe: AxeGlobal }).axe;
    const result = await axe.run(root, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(
      (violation) => `${violation.id} (${violation.impact}): ${violation.help} [${violation.nodes.length}x, bv. ${String(violation.nodes[0]?.target)}]`
    );
  });
}

/**
 * Hangt er na een mislukte verzending een fout aan een veld? Een veld met
 * `aria-invalid`, of het veld met focus dat met `aria-describedby` naar een
 * zichtbare foutmelding wijst.
 */
export async function fieldSpecificError(page: Page, scope: Locator): Promise<{ ok: boolean; detail: string }> {
  return scope.evaluate((root) => {
    const invalid = Array.from(root.querySelectorAll('[aria-invalid="true"]'));
    if (invalid.length) {
      return { ok: true, detail: `aria-invalid op ${invalid.length} veld(en)` };
    }
    const active = document.activeElement;
    const ids = active?.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean) ?? [];
    const texts = ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? '').filter(Boolean);
    if (texts.length) return { ok: true, detail: `focus beschreven door: ${texts.join(' / ')}` };
    const alerts = Array.from(root.ownerDocument.querySelectorAll('[role="alert"], [aria-live]'))
      .map((el) => el.textContent?.trim())
      .filter(Boolean);
    return {
      ok: false,
      detail: `geen veld met aria-invalid of aria-describedby; focus op ${active?.tagName ?? '-'}; meldingen: ${alerts.join(' / ') || 'geen'}`,
    };
  });
}
