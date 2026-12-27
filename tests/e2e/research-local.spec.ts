import { expect, test, type Page } from '@playwright/test';
import type { LookupRequest } from '../../src/lib/research/requests';
import { external, parent, world } from '../../src/lib/research/testkit';
import type { ExternalPerson } from '../../src/lib/research/types';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

/**
 * The whole research flow in a browser, saved through the real security rules
 * on the emulators. The outside sources are replaced by invented families, so
 * this never depends on another site. It creates its own tree, and runs only
 * locally (see testIgnore in playwright.config.ts), never on a deployment.
 */

const FATHERS = ['Edmund', 'Josiah', 'Barnabas', 'Silas', 'Gideon', 'Ezra', 'Amos', 'Caleb'];
const MOTHERS = ['', 'Prudence', 'Mercy', 'Tabitha', 'Comfort', 'Hester', 'Lydia', 'Thankful'];
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Eight generations of invented Fennimores; the last mother is only presumed. */
function fennimores(): Map<string, ExternalPerson> {
  const people = FATHERS.flatMap((given, g) => {
    const born = 1850 - g * 30;
    const place = g < 5 ? { name: 'Salem, Massachusetts', lat: 42.52, lon: -70.9 } : { name: 'Ipswich, England', lat: 52.06, lon: 1.16 };
    const last = g === FATHERS.length - 1;
    const father = external(100 + g, given, 'Fennimore', born, born + 60, {
      gender: 'male', birth: { date: String(born), year: born, place },
      parents: last ? [] : [parent(101 + g, 'father'), parent(201 + g, 'mother', g === FATHERS.length - 2 ? 'disputed' : 'cited')],
      ...(g === 1 ? { image: 'Josiah.png', article: 'Josiah Fennimore' } : {}),
    });
    const mother = external(200 + g, MOTHERS[g], 'Quillon', born + 2, born + 50, { gender: 'female', spouses: last ? [] : [{ id: `wd:Q${100 + g}`, role: 'spouse', strength: 'cited' }] });
    return g === 0 ? [father] : [father, mother];
  });
  return world(people);
}

function answer(people: Map<string, ExternalPerson>, request: LookupRequest): unknown {
  switch (request.op) {
    case 'people': return { people: request.ids.flatMap((id) => people.get(id) ?? []) };
    case 'search': return { people: [...people.values()].filter((p) => p.surname === request.surname && p.given === request.given) };
    case 'biography': return { biography: { title: request.title, text: 'Josiah Fennimore kept the Salem lighthouse for thirty years.', url: 'https://en.wikipedia.org/wiki/Example', license: 'CC BY-SA 4.0' } };
    case 'photo': return { photo: { file: request.file, imageUrl: 'https://upload.wikimedia.org/x.png', pageUrl: 'https://commons.wikimedia.org/wiki/File:X.png', author: 'A. Painter', license: 'Public domain' } };
    case 'marriages':
    case 'births': return { records: [] };
    case 'library': return { leads: [] };
    case 'descendants': return { people: [] };
  }
}

async function fakeSources(page: Page): Promise<LookupRequest[]> {
  const people = fennimores();
  const asked: LookupRequest[] = [];
  await page.route('**/api/research/sources', (route) => route.fulfill({ json: { sources: [{ id: 'wikidata', name: 'Wikidata', provides: 'Linked families', url: 'https://www.wikidata.org', state: 'ready' }] } }));
  await page.route('**/api/research/photo?*', (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/api/research/lookup', async (route) => {
    const request = route.request().postDataJSON() as LookupRequest;
    asked.push(request);
    // Slow enough that the reload below lands in the middle of the run.
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.fulfill({ json: answer(people, request) as object }).catch(() => undefined);
  });
  return asked;
}

/** People drawn on the fan chart (everyone in this tree is a direct ancestor). */
const peopleCount = (page: Page) => page.getByRole('button', { name: /^(Chart center|.*(father|mother)): /i }).count();

async function openPanel(page: Page) {
  const panel = page.locator('#research-panel');
  const grow = page.getByRole('button', { name: /Grow my tree|Researching/ });
  // The page also opens the panel by itself while research is running, so a click can arrive second and close it.
  await expect(async () => {
    if (!(await panel.isVisible())) await grow.click({ timeout: 2000 });
    await expect(panel).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  return panel;
}

test('a sketched family grows, survives a reload, and can be undone', async ({ page }) => {
  test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set.');
  test.setTimeout(150_000);
  await signInWithDemoAccount(page);
  const asked = await fakeSources(page);

  await page.getByRole('button', { name: 'Research a family' }).click();
  await page.locator('#sketch-self').fill('Maya Fennimore');
  await page.locator('#sketch-f').fill('Daniel Fennimore');
  await page.locator('#sketch-ff').fill('Edmund Fennimore');
  await page.getByLabel('Edmund Fennimore: born').fill('1850');
  await page.locator('#sketch-ff').locator('xpath=..').getByLabel('Has died').check();
  await page.getByLabel('Edmund Fennimore: died').fill('1910');
  await page.getByRole('button', { name: 'Create and research' }).click();
  await page.waitForURL(/\/tree\//);

  // Close the page partway: what was found is already saved, and the run carries on.
  await expect.poll(() => peopleCount(page), { timeout: 40_000 }).toBeGreaterThan(5);
  await page.reload();
  let panel = await openPanel(page);
  await expect.poll(() => peopleCount(page), { timeout: 20_000 }).toBeGreaterThan(5);
  // 3 sketched people, 7 more fathers, and the 6 mothers who are not in doubt.
  await expect.poll(() => peopleCount(page), { timeout: 60_000 }).toBe(16);
  await expect(panel.getByRole('button', { name: 'Undo', exact: true })).toBeVisible({ timeout: 30_000 });

  // The presumed mother waits for a decision.
  await panel.getByRole('tab', { name: /To review/ }).click();
  await expect(panel.getByText('Thankful Quillon', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Yes, add' }).click();
  await expect.poll(() => peopleCount(page), { timeout: 20_000 }).toBe(17);

  // Nobody who may be living was ever sent to a source.
  expect(JSON.stringify(asked)).not.toMatch(/Maya|Daniel/);

  // A found person carries a story, a portrait, a source, and the reason for the link.
  const treeUrl = page.url().split('?')[0];
  const treeId = treeUrl.split('/').pop();
  await page.goto(`/person/r-wd-Q101?tree=${treeId}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Josiah Fennimore');
  await expect(page.getByText('kept the Salem lighthouse')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Wikipedia, CC BY-SA 4.0' })).toBeVisible();
  await page.getByText('How we know').first().click();
  await expect(page.getByText(/Parish history/).first()).toBeVisible();

  await page.goto(treeUrl);
  panel = await openPanel(page);
  await panel.getByRole('button', { name: 'Undo', exact: true }).click();
  await panel.getByRole('button', { name: 'Undo research' }).click();
  await expect.poll(() => peopleCount(page), { timeout: 40_000 }).toBe(3);
  await page.reload();
  await expect.poll(() => peopleCount(page), { timeout: 20_000 }).toBe(3);
});
